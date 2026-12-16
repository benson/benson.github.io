// camzoom.exe <100-400> sets the Razer Kiyo Pro's digital zoom (100 = widest).
// It goes through Windows MediaCapture so it works while FFmpeg is streaming
// from the camera; the camera's DirectShow filter does not expose zoom here.
// Build (see README.md): the .NET Framework csc.exe with /platform:x64 and
// references to System.Runtime.dll plus Windows.Foundation, Windows.Devices and
// Windows.Media .winmd files from %WINDIR%\System32\WinMetadata.
using System;
using System.Linq;
using System.Threading;
using Windows.Foundation;
using Windows.Devices.Enumeration;
using Windows.Media.Capture;

static class CamZoom {
    static int Main(string[] args) {
        int zoom;
        if (args.Length != 1 || !int.TryParse(args[0], out zoom) || zoom < 100 || zoom > 400) {
            Console.Error.WriteLine("usage: camzoom <100-400>");
            return 2;
        }
        try { return Run(zoom); }
        catch (Exception e) { Console.Error.WriteLine("camzoom: " + e.Message); return 1; }
    }

    // csc cannot await WinRT operations without the unified Windows.winmd, so poll them.
    static T Wait<T>(IAsyncOperation<T> op) {
        while (op.Status == AsyncStatus.Started) Thread.Sleep(5);
        if (op.Status != AsyncStatus.Completed) throw op.ErrorCode ?? new Exception("operation " + op.Status);
        return op.GetResults();
    }
    static void Wait(IAsyncAction op) {
        while (op.Status == AsyncStatus.Started) Thread.Sleep(5);
        if (op.Status != AsyncStatus.Completed) throw op.ErrorCode ?? new Exception("operation " + op.Status);
    }

    static int Run(int zoom) {
        var devices = Wait(DeviceInformation.FindAllAsync(DeviceClass.VideoCapture));
        var camera = devices.FirstOrDefault(d => d.Id.IndexOf("VID_1532&PID_0E05", StringComparison.OrdinalIgnoreCase) >= 0);
        if (camera == null) { Console.Error.WriteLine("camzoom: Kiyo Pro not found"); return 3; }
        using (var capture = new MediaCapture()) {
            Wait(capture.InitializeAsync(new MediaCaptureInitializationSettings {
                VideoDeviceId = camera.Id,
                StreamingCaptureMode = StreamingCaptureMode.Video,
                SharingMode = MediaCaptureSharingMode.ExclusiveControl,
                MemoryPreference = MediaCaptureMemoryPreference.Cpu
            }));
            var control = capture.VideoDeviceController.Zoom;
            var caps = control.Capabilities;
            if (!caps.Supported) { Console.Error.WriteLine("camzoom: zoom not supported"); return 4; }
            double target = Math.Max(caps.Min, Math.Min(caps.Max, zoom));
            if (!control.TrySetValue(target)) { Console.Error.WriteLine("camzoom: camera refused zoom " + target); return 5; }
            double applied;
            if (!control.TryGetValue(out applied)) applied = target;
            Console.WriteLine((int)Math.Round(applied));
            return 0;
        }
    }
}
