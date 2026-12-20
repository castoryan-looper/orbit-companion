param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Security
[void][IO.Directory]::CreateDirectory($Directory)
$file = Join-Path $Directory "identity.dat"
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if (Test-Path -LiteralPath $file) {
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file), $null, $scope)
} else {
    $rsa = [Security.Cryptography.RSA]::Create(2048)
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=Orbit Companion",$rsa,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddDays(-1),$now.AddYears(3))
    $bytes = $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx,"")
    $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
    [IO.File]::WriteAllBytes($file,$encrypted)
    $cert.Dispose()
    $rsa.Dispose()
}
[Convert]::ToBase64String($bytes)
