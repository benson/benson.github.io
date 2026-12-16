' Stops the Home camera helper: the node process running host.mjs and any
' ffmpeg capture it started. Nothing else is touched.
Option Explicit
Dim wmi, p, c
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
For Each p In wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name='node.exe' AND CommandLine LIKE '%HomeCamera\\host.mjs%'")
  For Each c In wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name='ffmpeg.exe' AND ParentProcessId=" & p.ProcessId)
    c.Terminate
  Next
  p.Terminate
Next
