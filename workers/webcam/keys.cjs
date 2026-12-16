const {execFileSync} = require('node:child_process');
const qr=require('./qrcode.js')(0,'M');
const read="$s=Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'HomeCamera\\key.dat') | ConvertTo-SecureString; [Net.NetworkCredential]::new('',$s).Password";
const key=execFileSync('powershell.exe',['-NoProfile','-Command',read],{encoding:'utf8'}).trim();
if(!/^[A-Za-z0-9_-]{24}$/.test(key))throw Error('No local camera key');
const phone=require('node:crypto').createHash('sha256').update('iphone:'+key).digest('hex').slice(0,32);
qr.addData('https://bensonperry.com/webcam/pair#'+phone);
qr.make();
const matrix=Array.from({length:qr.getModuleCount()},(_,i)=>Array.from({length:qr.getModuleCount()},(_,j)=>qr.isDark(i,j)?'1':'0').join('')).join(',');
const ui=String.raw`
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$secret=[Console]::ReadLine()
$rows=[Console]::ReadLine().Split(',')
$form=New-Object Windows.Forms.Form
$form.Text='Home camera'
$form.ClientSize='460,565'
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
$form.BackColor='White'
$form.Font=New-Object Drawing.Font('Segoe UI',11)
function Add-Field($kind,$label,$x,$y,$w,$h){
  $c=New-Object ('Windows.Forms.'+$kind)
  $c.Text=$label;$c.SetBounds($x,$y,$w,$h);$form.Controls.Add($c);return $c
}
$label=Add-Field Label 'Viewing key for bensonperry.com/webcam' 25 20 415 30
$box=Add-Field TextBox '' 25 57 302 33
$box.ReadOnly=$true;$box.UseSystemPasswordChar=$true;$box.Text=$secret
$show=Add-Field Button 'Show' 336 52 96 38
$show.Add_Click({$box.UseSystemPasswordChar=!$box.UseSystemPasswordChar;if($box.UseSystemPasswordChar){$show.Text='Show'}else{$show.Text='Hide'}})
$copy=Add-Field Button 'Copy viewing key' 24 100 202 40
$copy.Add_Click({[Windows.Forms.Clipboard]::SetText($box.Text);$copy.Text='Copied'})
$label=Add-Field Label 'Scan with the old iPhone to pair its rear camera.' 25 170 425 32
$n=($rows.Length+8)*7
$image=New-Object Drawing.Bitmap($n,$n)
$g=[Drawing.Graphics]::FromImage($image)
$g.Clear([Drawing.Color]::White)
for($i=0;$i -lt $rows.Length;$i++){for($j=0;$j -lt $rows.Length;$j++){
 if($rows[$i][$j] -eq '1'){$g.FillRectangle([Drawing.Brushes]::Black,($j+4)*7,($i+4)*7,7,7)}
}}
$g.Dispose()
$pic=Add-Field PictureBox '' ((460-$n)/2) 198 $n $n
$pic.Image=$image
$label=Add-Field Label 'Keep this QR code and your viewing key private.' 25 527 425 30
if($env:CAMERA_SELFTEST -eq '1'){Write-Output "QR width $n";exit}
[void]$form.ShowDialog()
`;
execFileSync('powershell.exe',['-NoProfile','-STA','-Command',ui],{input:key+'\n'+matrix+'\n',stdio:['pipe','inherit','inherit']});
