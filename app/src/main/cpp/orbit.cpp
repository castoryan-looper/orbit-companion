#include "llama.h"
#include <jni.h>
#include <memory>
#include <string>
#include <vector>
#include <mutex>
#include <sys/auxv.h>
#include <asm/hwcap.h>

extern "C" {
void vosk_set_log_level(int);
void *vosk_model_new(const char *);
void vosk_model_free(void *);
void *vosk_recognizer_new(void *,float);
int vosk_recognizer_accept_waveform(void *,const char *,int);
const char *vosk_recognizer_partial_result(void *);
const char *vosk_recognizer_result(void *);
const char *vosk_recognizer_final_result(void *);
void vosk_recognizer_free(void *);
}

namespace {
std::mutex generation,dictation;
llama_model *model=nullptr;
void *speech=nullptr;
std::once_flag initialized;
std::string path(JNIEnv *e,jstring str){
    const char *data=e->GetStringUTFChars(str,nullptr);
    if(!data)return {};
    std::string out(data);
    e->ReleaseStringUTFChars(str,data);
    return out;
}
void quiet(ggml_log_level,const char *,void *){}
}
#define EDGE(ret,method) extern "C" JNIEXPORT ret JNICALL Java_com_orbit_companion_Edge_##method

EDGE(jboolean,supported)(JNIEnv *,jclass){
    const auto features=getauxval(AT_HWCAP);
    return (features & HWCAP_ASIMDDP) && (features & HWCAP_ASIMDHP);
}
EDGE(void,freeChat)(JNIEnv *,jclass){
    std::lock_guard<std::mutex> lock(generation);
    if(model){llama_model_free(model);model=nullptr;}
}
// All conversation state lives in a request-scoped context. Only model weights are shared.
EDGE(jint,generate)(JNIEnv *e,jclass,jstring file,jbyteArray prompt,jint limit,jobject output){
    std::lock_guard<std::mutex> lock(generation);
    try{
        std::call_once(initialized,[]{llama_log_set(quiet,nullptr);llama_backend_init();});
        if(!model){
            auto mp=llama_model_default_params();
            mp.n_gpu_layers=0;
            model=llama_model_load_from_file(path(e,file).c_str(),mp);
            if(!model)return -1;
        }
        const auto *vocab=llama_model_get_vocab(model);
        auto size=e->GetArrayLength(prompt);
        std::vector<char> text(size);
        e->GetByteArrayRegion(prompt,0,size,reinterpret_cast<jbyte *>(text.data()));
        std::vector<llama_token> tokens(2048);
        const int count=llama_tokenize(vocab,text.data(),size,tokens.data(),tokens.size(),false,true);
        if(count<1||count>1664)return -2;
        auto params=llama_context_default_params();
        params.n_ctx=2048;params.n_batch=128;params.n_ubatch=128;
        params.n_threads=4;params.n_threads_batch=4;
        std::unique_ptr<llama_context,decltype(&llama_free)> ctx(llama_init_from_model(model,params),llama_free);
        if(!ctx)return -1;
        auto cls=e->GetObjectClass(output);
        auto onPiece=e->GetMethodID(cls,"piece","([B)Z");
        if(!onPiece)return -1;
        auto publish=[&](const char *buf,int n){
            auto array=e->NewByteArray(n);
            if(!array)return false;
            if(n)e->SetByteArrayRegion(array,0,n,reinterpret_cast<const jbyte *>(buf));
            bool keep=e->CallBooleanMethod(output,onPiece,array);
            e->DeleteLocalRef(array);
            return !e->ExceptionCheck()&&keep;
        };
        for(int i=0;i<count;i+=128){
            if(!publish(nullptr,0))return 0;
            if(llama_decode(ctx.get(),llama_batch_get_one(tokens.data()+i,std::min(128,count-i))))return -3;
        }
        std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(
            llama_sampler_chain_init(llama_sampler_chain_default_params()),llama_sampler_free);
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_penalties(96,1.08f,0.0f,0.0f));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_k(30));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_p(.88f,1));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_temp(.42f));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_dist(917));
        int i=0;
        for(;i<std::min(384,limit);i++){
            auto token=llama_sampler_sample(sampler.get(),ctx.get(),-1);
            if(llama_vocab_is_eog(vocab,token))break;
            char part[1024];
            int n=llama_token_to_piece(vocab,token,part,sizeof(part),0,false);
            if(n<0)return -3;
            if(!publish(part,n))break;
            if(llama_decode(ctx.get(),llama_batch_get_one(&token,1)))return -3;
        }
        return i;
    }catch(...){return -1;}
}
EDGE(jlong,startSpeech)(JNIEnv *e,jclass,jstring directory){
    std::lock_guard<std::mutex> lock(dictation);
    vosk_set_log_level(-1);
    if(!speech)speech=vosk_model_new(path(e,directory).c_str());
    return speech?reinterpret_cast<jlong>(vosk_recognizer_new(speech,16000)):0;
}
EDGE(jstring,feed)(JNIEnv *e,jclass,jlong handle,jbyteArray audio){
    void *r=reinterpret_cast<void *>(handle);
    if(!r)return nullptr;
    const char *result;
    if(!audio)result=vosk_recognizer_final_result(r);
    else{
        auto n=e->GetArrayLength(audio);
        std::vector<char> data(n);
        e->GetByteArrayRegion(audio,0,n,reinterpret_cast<jbyte *>(data.data()));
        int accepted=vosk_recognizer_accept_waveform(r,data.data(),n);
        if(accepted<0)return nullptr;
        result=accepted?vosk_recognizer_result(r):vosk_recognizer_partial_result(r);
    }
    return result?e->NewStringUTF(result):nullptr;
}
EDGE(void,endSpeech)(JNIEnv *,jclass,jlong handle){
    if(handle)vosk_recognizer_free(reinterpret_cast<void *>(handle));
}
EDGE(void,freeSpeech)(JNIEnv *,jclass){
    std::lock_guard<std::mutex> lock(dictation);
    if(speech){vosk_model_free(speech);speech=nullptr;}
}
