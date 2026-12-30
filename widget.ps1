param([switch]$History,[switch]$Check)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
$mutex = [Threading.Mutex]::new($false,'Local\ModelWatchDesktop')
if (!$Check -and !$mutex.WaitOne(0)) {return}
[xml]$markup = Get-Content -LiteralPath "$PSScriptRoot\widget.xaml" -Raw -Encoding UTF8
$window = [Windows.Markup.XamlReader]::Load([System.Xml.XmlNodeReader]::new($markup))
$ui=@{}
foreach($name in 'source','compact','quit','model','status','body','light','expected','origin','time','handle','label','summary','change'){
  $ui[$name]=$window.FindName($name)
}
$area=[Windows.SystemParameters]::WorkArea
$window.Left=$area.Right-$window.Width-9
$window.Top=$area.Top+8
$script:mode=0
$script:snapshot=$null
$script:dismissed=''
$script:keys=@('latest','Codex','Claude','Gemini','Cursor','Antigravity','OpenCode','T3 Code')
foreach($name in 'alert','alertText','pin','editor','caption','target','save','clear','cancel','connect','feedback'){
  $ui[$name]=$window.FindName($name)
}
$pinFile=Join-Path $HOME '.modelwatch\targets.json'
function Read-Targets {
  if(Test-Path -LiteralPath $pinFile){return Get-Content -LiteralPath $pinFile -Raw -Encoding UTF8 | ConvertFrom-Json}
  return [PSCustomObject]@{}
}
function Set-Target([bool]$remove){
  try{
    $prefs=Read-Targets
    $value=$ui.target.Text.Trim()
    if($remove){$prefs.PSObject.Properties.Remove($script:editing)}
    else{
      if($value -cnotmatch '^[a-zA-Z0-9_.:/+@-]{1,120}(\[(1m|200k)\])?$' -or $value -match '^(auto|default|unknown|automatic|auto-select)$'){
        $ui.caption.Text='Tam model kimliğini gir. Örnek: claude-opus-5-6'
        return
      }
      $entry=@{model=$value;since=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
      $prefs | Add-Member -NotePropertyName $script:editing -NotePropertyValue $entry -Force
    }
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($pinFile))
    [IO.File]::WriteAllText($pinFile,($prefs | ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
    $ui.editor.Visibility='Collapsed'
    Show-Reading
  }catch{$ui.caption.Text='Model tercihi kaydedilemedi.'}
}
$ui.save.Add_Click({Set-Target $false})
$ui.clear.Add_Click({Set-Target $true})
$ui.cancel.Add_Click({$ui.editor.Visibility='Collapsed'})
$ui.alert.Add_Click({$script:dismissed=$script:snapshot.alert.id;$ui.alert.Visibility='Collapsed'})
$ui.connect.Add_Click({
  $app=$script:keys[$script:mode]
  if($app -notin 'Cursor','Antigravity'){return}
  $result=& node.exe "$PSScriptRoot\editor-setup.mjs" $app install 2>&1
  $ui.feedback.Visibility='Visible'
  $ui.feedback.Text=if($LASTEXITCODE -eq 0){"Bağlantı kuruldu. $app uygulamasını yeniden başlat."}else{'Bağlantı kurulamadı. Hook ayarlarını kontrol et.'}
})
$ui.pin.Add_Click({
  $script:editing=if($script:mode){$script:keys[$script:mode]}else{$script:snapshot.latest.source}
  if(!$script:editing){return}
  $ui.caption.Text=$script:editing+' · Yeni kayıtlar için tam model adı'
  $ui.target.Text=$script:snapshot.($script:editing).reported
  try{$pref=(Read-Targets).($script:editing);if($pref){$ui.target.Text=$pref.model}}catch{}
  $ui.editor.Visibility='Visible'
  [void]$ui.target.Focus()
  $ui.target.SelectAll()
})
function Show-Reading {
  $key=$script:keys[$script:mode]
  $ui.source.Content=if($script:mode){$key}elseif($script:snapshot.latest){'Oto · '+$script:snapshot.latest.source}else{'Oto'}
  $record=$script:snapshot.$key
  $current=if($script:mode){$key}else{$record.source}
  $ui.connect.Visibility=if($key -in 'Cursor','Antigravity'){'Visible'}else{'Collapsed'}
  $ui.connect.Content="$key · Yerel hook kur / güncelle"
  $ui.pin.IsEnabled=!!$current
  $ui.pin.Content='Beklenen modeli belirle'
  try{
    if($current){$pref=(Read-Targets).$current;if($pref){$ui.pin.Content='Hedef · '+$pref.model}}
  }catch{$ui.pin.Content='Tercih okunamadı'}
  $a=$script:snapshot.alert
  $ui.alert.Visibility='Collapsed'
  if($a -and $a.id -ne $script:dismissed){
    $at=[DateTimeOffset]::FromUnixTimeMilliseconds($a.time).LocalDateTime.ToString('HH:mm')
    $why=switch($a.type){'target' {'Hedef farklı'} 'telemetry' {'Telemetri farklı'} 'fallback' {'Sunucu fallback bildirdi'} default {'Model adları farklı'}}
    $ui.alertText.Text="$($a.source) · $at · $why`n$($a.expected) → $($a.reported)"
    $ui.alert.Visibility='Visible'
  }
  $color='#B3C8FD'
  $ui.model.Text='Kayıt yok'
  $ui.status.Text='Ana ajan bekleniyor'
  $ui.time.Text='-'
  $ui.expected.Text='-'
  $ui.origin.Text='ModelWatch'
  $ui.label.Text='Tur ayarı'
  $ui.summary.Visibility=$ui.change.Visibility='Collapsed'
  if ($record) {
    if($record.source -in 'OpenCode','T3 Code'){$ui.label.Text='Seçim'}
    if($record.evidence -eq 'hook'){$ui.label.Text='Çağrı öncesi'}
    $ui.model.Text=if($record.reported){$record.reported}else{'Model bekleniyor'}
    if ($record.expected){$ui.expected.Text=$record.expected}
    $ui.origin.Text=$record.source
    $when=[DateTimeOffset]::FromUnixTimeMilliseconds($record.time).LocalDateTime
    $ui.time.Text=$when.ToString('dd.MM  HH:mm:ss')
    $ui.time.ToolTip=$when.ToString('dd.MM.yyyy HH:mm:ss')
    switch($record.status){
      'same' {$color='#6BEABA'; $ui.status.Text='Model adları eşleşti'}
      'diff' {$color='#FF8B86'; $ui.status.Text='Model adları farklı'}
      default {$ui.status.Text=if($record.reported){'Tur ayarı bilinmiyor'}else{'Kullanım kaydı bekleniyor'}}
    }
  }elseif($script:mode){
    $state=$script:snapshot.sources[$script:mode-1]
    $ui.origin.Text=$key
    $ui.status.Text=if($state.errors){'Kayıt okunamadı'}elseif(!$state.detected){'Yerel kaynak bulunamadı'}elseif($key -eq 'Cursor'){'Yanıt bağlantısı bekleniyor'}else{'Model bilgisi bekleniyor'}
  }elseif($script:snapshot.errors){$ui.status.Text='Kaynak bulunamadı veya okunamadı'}
  $event=$script:snapshot.change
  if($key -eq 'Claude' -or $record.source -eq 'Claude' -or ($key -eq 'latest' -and $event.time -gt $record.time)){
    $c=$script:snapshot.counts
    $ui.summary.Visibility='Visible'
    $ui.summary.Text="$($c.total) kayıt · $($c.diff) fark · $($c.unknown) eksik · $($c.children) alt ajan kaydı"
    if($record.source -eq 'Claude'){
      $ui.label.Text='İstenen'
      if(!$record.expected){$ui.status.Text='İstenen model bilinmiyor'}
      if($record.conflict){$ui.status.Text='Çelişkili istek kayıtları'}
      if($record.telemetry){
        $ui.origin.Text='Claude · OTLP'
        if($record.disagrees){$color='#FF8B86';$ui.status.Text='Telemetri farklı · '+$record.telemetry.reported}
        if($record.telemetry.fallback){$color='#FFAF72';$ui.status.Text='Sunucu fallback bildirdi'}
      }
    }
    if($event -and ($key -eq 'Claude' -or $event.time -gt $record.time -or ($record.session -eq $event.session -and $event.time -gt $record.time-600000))){
      $ui.change.Visibility='Visible'
      $ui.change.Foreground='#B3C8FD'
      $reason=switch($event.reason){
        'auto' {$ui.change.Foreground='#FFAF72'; 'Otomatik değişim'}
        'resume' {'Oturum geri yüklendi'}
        'sdk' {'İstemci değişikliği'}
        'command' {'Komutla değişim'}
        'picker' {'Kullanıcı seçimi'}
        default {'Model değişimi'}
      }
      if($event.kind -eq 'PreModelSwitch'){$reason='Değişim talebi'}
      $stamp=[DateTimeOffset]::FromUnixTimeMilliseconds($event.time).LocalDateTime.ToString('dd.MM HH:mm')
      $ui.change.Text="Claude · $reason · $stamp`n$($event.from) → $($event.to)"
    }
  }
  if($record.target -and $record.target -cne $record.reported){
    $ui.label.Text='Hedefiniz'
    $ui.expected.Text=$record.target
    $color='#FF8B86'
    $ui.status.Text='Kayıt hedefinizden farklı'
  }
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
$ui.source.Add_Click({
  $menu=[Windows.Controls.ContextMenu]::new()
  $names=@('Otomatik','Codex','Claude Code','Gemini CLI','Cursor','Antigravity','OpenCode','T3 Code')
  for($i=0;$i -lt $names.Length;$i++){
    $item=[Windows.Controls.MenuItem]::new()
    $item.Tag=$i
    $label=$names[$i]
    if($i -and $script:snapshot){
      $app=$script:snapshot.sources[$i-1]
      $row=$script:snapshot.($app.source)
      $label+='   ·   '
      $label+=if($row.reported){$row.reported}elseif($app.detected){'Veri bekleniyor'}else{'Bulunamadı'}
    }
    $item.Header=$label
    $item.IsChecked=$script:mode -eq $i
    $item.Add_Click({$script:mode=[int]$this.Tag;$ui.editor.Visibility=$ui.feedback.Visibility='Collapsed'; Show-Reading})
    [void]$menu.Items.Add($item)
  }
  $menu.PlacementTarget=$ui.source
  $menu.Placement='Bottom'
  $ui.source.ContextMenu=$menu
  $menu.IsOpen=$true
})
$ui.handle.Add_MouseLeftButtonDown({if($_.LeftButton -eq 'Pressed'){$window.DragMove()}})
$feed=[Diagnostics.Process]::new()
$feed.StartInfo.FileName=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$feed.StartInfo.WorkingDirectory=$PSScriptRoot
$feed.StartInfo.Arguments='widget-feed.mjs'
if($Check){$feed.StartInfo.Arguments+=' --once'}
elseif($History){$feed.StartInfo.Arguments+=' --history'}
$feed.StartInfo.UseShellExecute=$false
$feed.StartInfo.CreateNoWindow=$true
$feed.StartInfo.RedirectStandardOutput=$true
$feed.StartInfo.StandardOutputEncoding=[Text.Encoding]::UTF8
$timer=[Windows.Threading.DispatcherTimer]::new()
$timer.Interval=[TimeSpan]::FromMilliseconds(400)
try {
  [void]$feed.Start()
  $script:read=$feed.StandardOutput.ReadLineAsync()
  if($Check){
    if(!$script:read.Wait(15000)){throw 'Feed timeout'}
    $script:snapshot=$script:read.Result | ConvertFrom-Json
    Show-Reading
    $window.ShowActivated=$false
    $window.Show()
    $window.UpdateLayout()
    $height=$window.ActualHeight
    if(!$window.IsVisible -or $height -lt 110 -or $window.ActualWidth -lt 300){throw 'Invalid widget layout'}
    $click=[Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent)
    $ui.compact.RaiseEvent($click)
    $window.UpdateLayout()
    if($ui.body.Visibility -ne 'Collapsed'){throw 'Compact mode failed'}
    $ui.source.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))
    foreach($entry in $ui.source.ContextMenu.Items){
      $entry.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.MenuItem]::ClickEvent))
      if($script:mode -ne $entry.Tag){throw 'Source switch failed'}
    }
    $ui.source.ContextMenu.IsOpen=$false
    $script:snapshot.alert=[PSCustomObject]@{id='sample';time=1000;source='Codex';type='names';expected='astra';reported='luna'}
    Show-Reading
    if($ui.alert.Visibility -ne 'Visible' -or $ui.alertText.Text -notlike '*astra*luna*'){throw 'Mismatch banner failed'}
    $ui.alert.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Button]::ClickEvent))
    if($ui.alert.Visibility -ne 'Collapsed'){throw 'Alert dismissal failed'}
    Write-Output ("Widget {0} x {1} at {2},{3}. Source and compact mode OK." -f $window.ActualWidth,$height,$window.Left,$window.Top)
    $window.Close()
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
