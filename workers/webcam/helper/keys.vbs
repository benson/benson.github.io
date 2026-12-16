' Shows the viewing key and iPhone pairing QR (keys.cjs) without a console window.
Option Explicit
Dim sh, fso, dir, node
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
node = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
If Not fso.FileExists(node) Then node = "node.exe"
sh.CurrentDirectory = dir
sh.Run """" & node & """ """ & dir & "\keys.cjs""", 0, False
