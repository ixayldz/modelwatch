param([switch]$History,[switch]$Check)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
$mutex = [Threading.Mutex]::new($false,'Local\ModelWatchDesktop')
if (!$Check -and !$mutex.WaitOne(0)) {return}
[xml]$markup = Get-Content -LiteralPath "$PSScriptRoot\widget.xaml" -Raw -Encoding UTF8
$window = [Windows.Markup.XamlReader]::Load([System.Xml.XmlNodeReader]::new($markup))
$ui=@{}
foreach($name in 'source','compact','quit','model','status','body','light','expected','origin','time','handle'){
  $ui[$name]=$window.FindName($name)
}
$area=[Windows.SystemParameters]::WorkArea
$window.Left=$area.Right-$window.Width-9
$window.Top=$area.Top+8
$script:mode=0
$script:snapshot=$null
function Show-Reading {
  $key=@('latest','Codex','Claude')[$script:mode]
  $ui.source.Content=@('Oto','Codex','Claude')[$script:mode]
  $record=$script:snapshot.$key
  $color='#B3C8FD'
  $ui.model.Text='Kayıt yok'
  $ui.status.Text='Ana ajan bekleniyor'
  $ui.time.Text='-'
  $ui.expected.Text='-'
  $ui.origin.Text='ModelWatch'
  if ($record) {
    $ui.model.Text=if($record.reported){$record.reported}else{'Model bekleniyor'}
    if ($record.expected){$ui.expected.Text=$record.expected}
    $ui.origin.Text=$record.source+' / Ana ajan'
    $when=[DateTimeOffset]::FromUnixTimeMilliseconds($record.time).LocalDateTime
    $ui.time.Text=$when.ToString('dd.MM  HH:mm:ss')
    switch($record.status){
      'same' {$color='#6BEABA'; $ui.status.Text='Model adları eşleşti'}
      'diff' {$color='#FFAF72'; $ui.status.Text='Model adları farklı'}
      default {$ui.status.Text=if($record.reported){'Tur ayarı bilinmiyor'}else{'Kullanım kaydı bekleniyor'}}
    }
    if($script:mode -eq 0){$ui.source.Content='Oto / '+$record.source}
  }elseif($script:snapshot.errors){$ui.status.Text='Kaynak bulunamadı veya okunamadı'}
  $ui.model.ToolTip=$ui.model.Text
  $ui.expected.ToolTip=$ui.expected.Text
  $ui.light.Fill=$color
  $ui.status.Foreground=$color
}
$ui.quit.Add_Click({$window.Close()})
$ui.compact.Add_Click({
  if($ui.body.Visibility -eq 'Visible'){$ui.body.Visibility='Collapsed';$ui.compact.Content='+'}
  else{$ui.body.Visibility='Visible';$ui.compact.Content='−'}
})
$ui.source.Add_Click({$script:mode=($script:mode+1)%3; Show-Reading})
$ui.handle.Add_MouseLeftButtonDown({if($_.LeftButton -eq 'Pressed'){$window.DragMove()}})
$feed=[Diagnostics.Process]::new()
$feed.StartInfo.FileName=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$feed.StartInfo.WorkingDirectory=$PSScriptRoot
$feed.StartInfo.Arguments='widget-feed.mjs'
if($History){$feed.StartInfo.Arguments+=' --history'}
$feed.StartInfo.UseShellExecute=$false
$feed.StartInfo.CreateNoWindow=$true
$feed.StartInfo.RedirectStandardOutput=$true
$timer=[Windows.Threading.DispatcherTimer]::new()
$timer.Interval=[TimeSpan]::FromMilliseconds(400)
try {
  [void]$feed.Start()
  $script:read=$feed.StandardOutput.ReadLineAsync()
  if($Check){
    if(!$script:read.Wait(15000)){throw 'Feed timeout'}
    $script:snapshot=$script:read.Result | ConvertFrom-Json
    Show-Reading
    $window.Measure([Windows.Size]::new(334,500))
    Write-Output ($ui.status.Text+' '+$window.DesiredSize)
    return
  }
  $timer.Add_Tick({
    if(!$script:read.IsCompleted){return}
    try{
      if(!$script:read.Result){throw 'Feed closed'}
      $script:snapshot=$script:read.Result | ConvertFrom-Json
      Show-Reading
      $script:read=$feed.StandardOutput.ReadLineAsync()
    }catch{
      $timer.Stop()
      $ui.status.Text='Bağlantı kesildi. Yeniden başlat.'
      $ui.light.Fill=$ui.status.Foreground='#FFAF72'
      $ui.source.IsEnabled=$false
    }
  })
  $timer.Start()
  [void]$window.ShowDialog()
}finally{
  $timer.Stop()
  if(!$feed.HasExited){$feed.Kill()}
  $feed.Dispose()
  $mutex.Dispose()
}
