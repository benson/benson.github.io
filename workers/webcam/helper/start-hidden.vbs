' Starts the Home camera helper (host.mjs) with no window.
' Output goes to host.log next to this script; a log over 5 MB moves to
' host.old.log first. Does nothing if the helper is already running.
Option Explicit
Dim sh, fso, dir, logf, oldf, node
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)

If GetObject("winmgmts:\\.\root\cimv2").ExecQuery( _
  "SELECT ProcessId FROM Win32_Process WHERE Name='node.exe' AND CommandLine LIKE '%HomeCamera\\host.mjs%'").Count > 0 Then WScript.Quit 0

logf = dir & "\host.log"
oldf = dir & "\host.old.log"
If fso.FileExists(logf) Then
  If fso.GetFile(logf).Size > 5242880 Then
    If fso.FileExists(oldf) Then fso.DeleteFile oldf, True
    fso.MoveFile logf, oldf
  End If
End If

node = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
If Not fso.FileExists(node) Then node = "node.exe"
sh.CurrentDirectory = dir
' cmd /c "" "node" "host.mjs" >> "host.log" 2>&1 "", window style 0 = hidden
sh.Run "cmd.exe /d /c """"" & node & """ """ & dir & "\host.mjs"" >> """ & logf & """ 2>&1""", 0, False
