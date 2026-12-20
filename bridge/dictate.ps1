$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$inputStream=[Console]::OpenStandardInput()
$audio=New-Object IO.MemoryStream
try {
    $inputStream.CopyTo($audio)
    if($audio.Length -gt 1920000 -or $audio.Length -lt 6400){throw 'Invalid audio'}
    $audio.Position=0
    $format=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
    $engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new([Globalization.CultureInfo]::GetCultureInfo("zh-CN"))
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.SetInputToAudioStream($audio,$format)
    $result=New-Object Collections.Generic.List[string]
    for($i=0; $i -lt 64; $i++){
        $phrase=$engine.Recognize([TimeSpan]::FromSeconds(61))
        if($null -eq $phrase){break}
        if($phrase.Text){$result.Add($phrase.Text)}
    }
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    [Console]::Write(($result -join ([char]0xFF0C)))
} finally {
    if($engine){$engine.Dispose()}
    $audio.Dispose()
}
