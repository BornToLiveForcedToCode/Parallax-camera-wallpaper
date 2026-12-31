// Build alongside Desktop.cs with the application's per-monitor DPI manifest.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Orbita {
internal sealed class CoverageTest : Form {
    [DllImport("user32.dll")] static extern int GetGuiResources(IntPtr process,int kind);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int how);
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    [DllImport("gdi32.dll")] static extern bool GdiFlush();
    static Rectangle area;
    protected override bool ShowWithoutActivation { get { return true; } }
    CoverageTest(){
        ShowInTaskbar=false;
        StartPosition=FormStartPosition.Manual;
        FormBorderStyle=FormBorderStyle.None;
        Bounds=area;
    }
    void Place(int x,int y,int w,int h){
        var box=new Rectangle(area.X+x,area.Y+y,w,h);
        Bounds=box;
        Show();
        ShowWindow(Handle,4); // SW_SHOWNOACTIVATE
        Bounds=box;
        if(Bounds!=box)throw new Exception("Unexpected test bounds "+Bounds);
    }
    static void Check(string label,bool expected,Form ignored=null){
        Application.DoEvents();
        DwmFlush();
        if(Desktop.AreaCovered(area,IntPtr.Zero,ignored==null?IntPtr.Zero:ignored.Handle)!=expected)
            throw new Exception("Coverage mismatch: "+label);
        Console.WriteLine("OK "+label);
    }
    [STAThread] static int Main(){
        try{
            var screen=SystemInformation.VirtualScreen;
            area=new Rectangle(screen.Left-1600,screen.Top-1100,1200,800);
            Check("empty",false);
            using(var a=new CoverageTest())
            using(var b=new CoverageTest())
            using(var c=new CoverageTest())
            using(var d=new CoverageTest()){
                a.Place(0,0,600,800);
                Check("one half",false);
                b.Place(600,0,600,800);
                Check("two halves",true);
                Check("exclude wallpaper",false,a);
                b.Place(601,0,599,800);
                Check("one pixel gap",false);
                b.Place(400,0,700,800);
                Check("overlap with uncovered strip",false);
                b.Place(400,0,850,800);
                Check("overlap and overshoot",true);
                b.Opacity=.6;
                Check("translucent",false);
                b.Opacity=1;
                b.Hide();
                Check("hidden",false);
                a.Place(0,0,1200,800);
                Check("single full window",true);
                using(var region=new Region(a.ClientRectangle)){
                    region.Exclude(new Rectangle(700,100,3,5));
                    a.Region=region;
                    Check("hole in window region",false);
                    a.Region=null;
                }
                a.Place(0,0,600,400);
                b.Place(600,0,600,400);
                c.Place(0,400,600,400);
                d.Place(600,400,600,400);
                Check("four quadrants",true);
                var handle=Process.GetCurrentProcess().Handle;
                // Let the process-wide GDI handle cache warm up before measuring.
                for(int i=0;i<100;i++)Desktop.AreaCovered(area,IntPtr.Zero,IntPtr.Zero);
                GdiFlush();
                int before=GetGuiResources(handle,0);
                var timer=Stopwatch.StartNew();
                for(int i=0;i<2000;i++)
                    if(!Desktop.AreaCovered(area,IntPtr.Zero,IntPtr.Zero))throw new Exception("Repeated coverage");
                timer.Stop();
                GdiFlush();
                int after=GetGuiResources(handle,0);
                Console.WriteLine("2000 scans, {0:F2} ms total, GDI {1} -> {2}",timer.Elapsed.TotalMilliseconds,before,after);
                if(after>before)throw new Exception("GDI leak");
                ShowWindow(d.Handle,7); // SW_SHOWMINNOACTIVE
                Check("minimized",false);
            }
            return 0;
        }catch(Exception ex){Console.Error.WriteLine(ex);return 1;}
    }
}
}
