param(
    [Parameter(Mandatory)] [string] $Adb,
    [string] $Serial = 'emulator-5554',
    [string] $MetroUrl = '',
    [string] $Screenshots = ''
)
$ErrorActionPreference = 'Stop'
$gymPackage = 'com.ekvilizium.gymjournal'

function Invoke-GymAdb([string[]] $GymArgs) {
    $gymOutput = & $Adb -s $Serial @GymArgs
    if ($LASTEXITCODE -ne 0) { throw "ADB failed: $gymOutput" }
    return $gymOutput
}

function Get-GymScreen {
    $ErrorActionPreference = 'Continue'
    for ($gymWait = 0; $gymWait -lt 12; $gymWait++) {
        $gymDump = & $Adb -s $Serial shell uiautomator dump /sdcard/gym-smoke.xml 2>$null
        if ($LASTEXITCODE -eq 0 -and $gymDump -match 'UI hierchary dumped|UI hierarchy dumped') {
            return [xml]((Invoke-GymAdb @('shell','cat','/sdcard/gym-smoke.xml')) -join '')
        }
        Start-Sleep -Milliseconds 500
    }
    throw 'The emulator did not provide a screen tree.'
}

function Find-GymView($Screen, [string] $GymPattern) {
    return @($Screen.SelectNodes('//node')) | Where-Object {
        $_.GetAttribute('text') -match $GymPattern -or $_.GetAttribute('content-desc') -match $GymPattern
    } | Select-Object -First 1
}

function Press-Gym([string] $GymPattern, [switch] $Scroll, [switch] $InputField) {
    for ($gymAttempt = 0; $gymAttempt -lt 5; $gymAttempt++) {
        $gymTree = Get-GymScreen
        $gymView = if ($InputField) {
            @($gymTree.SelectNodes('//node[@class="android.widget.EditText"]')) |
                Where-Object { $_.GetAttribute('content-desc') -match $GymPattern } |
                Select-Object -First 1
        } else { Find-GymView $gymTree $GymPattern }
        if ($gymView -and $gymView.bounds -match '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') {
            $gymX = [string][int](([int]$Matches[1] + [int]$Matches[3])/2)
            $gymY = [string][int](([int]$Matches[2] + [int]$Matches[4])/2)
            Invoke-GymAdb @('shell','input','tap',$gymX,$gymY) | Out-Null
            return
        }
        if ($Scroll -and $gymAttempt -gt 0) { Invoke-GymAdb @('shell','input','swipe','490','1880','490','800','440') | Out-Null }
    }
    throw "Screen element missing: $GymPattern"
}

function Save-GymImage([string] $Label) {
    if (!$Screenshots) { return }
    New-Item -ItemType Directory -Path $Screenshots -Force | Out-Null
    Invoke-GymAdb @('shell','screencap','-p','/sdcard/gym-smoke.png') | Out-Null
    Invoke-GymAdb @('pull','/sdcard/gym-smoke.png',(Join-Path $Screenshots "$Label.png")) | Out-Null
}

function Restart-Gym {
    Invoke-GymAdb @('shell','am','force-stop',$gymPackage) | Out-Null
    if ($MetroUrl) {
        $gymUri = "gymjournal://expo-development-client/?url=$([uri]::EscapeDataString($MetroUrl))"
        Invoke-GymAdb @('shell','am','start','-W','-a','android.intent.action.VIEW','-d',$gymUri,$gymPackage) | Out-Null
    } else {
        Invoke-GymAdb @('shell','am','start','-W','-n',"$gymPackage/.MainActivity") | Out-Null
    }
}

if (!$Serial.StartsWith('emulator-')) { throw 'This smoke test is intended for an emulator.' }
Restart-Gym
$gymScreen = Get-GymScreen
if (Find-GymView $gymScreen '^Continue$') { Press-Gym '^Continue$' }
if (Find-GymView (Get-GymScreen) '^Открыть дневник$') { Press-Gym '^Открыть дневник$' }
Save-GymImage 'today'

if (Find-GymView (Get-GymScreen) '^Продолжить тренировку$') { Press-Gym '^Продолжить тренировку$' }
elseif (Find-GymView (Get-GymScreen) '^Начать по программе$') { Press-Gym '^Начать по программе$' }
else {
    Press-Gym '^Тренировка'
    Press-Gym '\d+ упр\.$'
}

Press-Gym '^Вес, кг$' -Scroll -InputField
Invoke-GymAdb @('shell','input','text','65') | Out-Null
Invoke-GymAdb @('shell','input','keyevent','4') | Out-Null
Press-Gym '^Повторения$' -Scroll -InputField
Invoke-GymAdb @('shell','input','text','8') | Out-Null
Invoke-GymAdb @('shell','input','keyevent','4') | Out-Null
Press-Gym '^Готово$' -Scroll
Save-GymImage 'workout'
Restart-Gym
Press-Gym '^Продолжить тренировку$'
if (!(Find-GymView (Get-GymScreen) '^1/\d+$')) { throw 'The workout was not restored' }
Press-Gym '^Завершить тренировку$' -Scroll
Press-Gym '^Завершить$'
if (!(Find-GymView (Get-GymScreen) '^Тренировка завершена$')) { throw 'The workout was not completed' }
Write-Output 'Android smoke: opened the journal, recorded a working set, killed the process, restored it and finished the workout.'
