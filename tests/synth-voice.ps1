param([switch]$Suggestion)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$s.SelectVoice('Microsoft Huihui Desktop')
$format=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$out=New-Object IO.MemoryStream
$s.SetOutputToAudioStream($out,$format)
$name='build\voice.pcm'
if($Suggestion){
    $name='build\suggestion.pcm'
    $s.Speak([string]::Join('',[char[]]@(0x91c7,0x7528,0x5efa,0x8bae)))
}else{
$s.Speak([string]::Join('',[char[]]@(0x8bf7,0x5e2e,0x6211,0x68c0,0x67e5,0x4e00,0x4e0b,0x8fd9,0x5f20,0x56fe,0x7247)))
}
$s.SetOutputToNull()
[IO.File]::WriteAllBytes((Join-Path $PWD $name),($out.ToArray()+[byte[]]::new(20000)))
$s.Dispose()
$out.Dispose()
