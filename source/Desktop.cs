using System;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;

namespace Orbita {
internal sealed class Desktop {
    internal delegate bool WindowVisitor(IntPtr window, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string name, string title);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor f, IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr w,uint msg,IntPtr wp,IntPtr lp,uint flags,uint ms,out IntPtr result);
    [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetParent(IntPtr w,IntPtr parent);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr w,uint relation);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w,int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr w,int index,int value);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr w,uint key,byte alpha,uint flags);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int width,int height,uint flags);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr w,ref Point point);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w,out Edges rect);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w,System.Text.StringBuilder name,int max);
    [StructLayout(LayoutKind.Sequential)] struct Edges {public int Left, Top, Right, Bottom;}
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int how);
    [DllImport("user32.dll")] static extern bool InvalidateRect(IntPtr window,IntPtr rect,bool erase);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,uint msg,IntPtr wParam,IntPtr lParam);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window,int attr,ref int value,int count);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int attr,out int value,int count);
    const int STYLE=-16, EXSTYLE=-20, WS_CHILD=0x40000000, WS_POPUP=unchecked((int)0x80000000);
    const int LAYERED=0x80000, TOOL=0x80, APP=0x40000, NOACTIVATE=0x08000000;
    const uint NOFOCUS=0x0010, FRAME=0x0020, SHOW=0x0040;
    IntPtr parent, after, hwnd, covering;
    int style, extra;
    Rectangle oldRect;
    internal bool Active {get; private set;}
    internal bool Valid {get {return IsWindow(parent) && GetParent(hwnd)==parent &&
        (after==IntPtr.Zero || (IsWindow(after) && GetParent(after)==parent));}}
    // Explorer can put its new wallpaper surface above our window on a slide change.
    internal bool Maintain() {
        if(!Valid)return false;
        if(Screen.PrimaryScreen.Bounds!=Bounds || !IsWindowVisible(hwnd))return Place();
        if(GetWindow(hwnd,3)==after)return true; // GW_HWNDPREV
        return SetWindowPos(hwnd,after,0,0,0,0,NOFOCUS|0x0001|0x0002);
    }
    internal Rectangle Bounds {get;private set;}
    static bool CoversArea(IntPtr w,Rectangle area) {
        Edges r;
        if(w==IntPtr.Zero || !IsWindowVisible(w) || IsIconic(w) || !GetWindowRect(w,out r))return false;
        // Some maximized windows leave a thin border inside the work area.
        int inset=IsZoomed(w)?8:1;
        return r.Left<=area.Left+inset && r.Top<=area.Top+inset &&
               r.Right>=area.Right-inset && r.Bottom>=area.Bottom-inset;
    }
    internal bool Covered() {
        IntPtr fg=GetForegroundWindow();
        if(fg!=IntPtr.Zero && (fg==hwnd||fg==parent||fg==GetShellWindow())){
            covering=IntPtr.Zero;return false;
        }
        var area=Screen.PrimaryScreen.WorkingArea;
        if(CoversArea(fg,area)){
            if(fg!=covering){
                var name=new System.Text.StringBuilder(80);
                GetClassName(fg,name,80);
                if(name.ToString()=="Progman"||name.ToString()=="WorkerW"){
                    covering=IntPtr.Zero;return false;
                }
                covering=fg;
            }
            return true;
        }
        // Taskbar flyouts and dialogs may take focus without uncovering
        // the wallpaper. Do not accept a new head origin during that time.
        int cloaked;
        if(fg!=covering && CoversArea(covering,area) &&
            DwmGetWindowAttribute(covering,14,out cloaked,4)==0 && cloaked==0)return true;
        covering=IntPtr.Zero;
        return false;
    }
    internal static void Drag(IntPtr handle) {
        ReleaseCapture();
        SendMessage(handle,0xA1,new IntPtr(2),IntPtr.Zero);
    }
    // Keep the same HWND and WebView2 controller when returning to preview.
    internal static void Taskbar(IntPtr handle,bool show){
        int flags=GetWindowLong(handle,EXSTYLE);
        if(show)ShowWindow(handle,0);
        SetWindowLong(handle,EXSTYLE,show?(flags&~TOOL)|APP:(flags&~APP)|TOOL);
        if(show)ShowWindow(handle,5);
    }
    internal static void Corners(IntPtr handle,bool rounded) {
        int style=rounded?2:1;
        DwmSetWindowAttribute(handle,33,ref style,sizeof(int));
    }
    // Discover Explorer's icon and wallpaper windows. There are two different
    // layouts in use. Never attach to the icon list itself or hide system HWNDs.
    bool Discover() {
        parent=after=covering=IntPtr.Zero;
        IntPtr pm=FindWindow("Progman",null),result;
        if(pm==IntPtr.Zero)return false;
        SendMessageTimeout(pm,0x052C,new IntPtr(13),new IntPtr(1),2,1000,out result);
        IntPtr icons=FindWindowEx(pm,IntPtr.Zero,"SHELLDLL_DefView",null);
        IntPtr backing=FindWindowEx(pm,IntPtr.Zero,"WorkerW",null);
        if(icons!=IntPtr.Zero && (backing!=IntPtr.Zero || (GetWindowLong(pm,EXSTYLE)&0x00200000)!=0)) {
            parent=pm; after=icons;
            return true;
        }
        EnumWindows(delegate(IntPtr top,IntPtr ignored){
            if(FindWindowEx(top,IntPtr.Zero,"SHELLDLL_DefView",null)!=IntPtr.Zero) {
                parent=FindWindowEx(IntPtr.Zero,top,"WorkerW",null);
                return parent==IntPtr.Zero;
            }
            return true;
        },IntPtr.Zero);
        return parent!=IntPtr.Zero;
    }
    internal bool Reconnect() {
        if(!Active || !IsWindow(hwnd) || !Discover())return false;
        return Bind();
    }
    bool Bind() {
        SetWindowLong(hwnd,EXSTYLE,(extra&~APP)|TOOL|NOACTIVATE|(after!=IntPtr.Zero?LAYERED:0));
        SetParent(hwnd,parent);
        return Valid && (after==IntPtr.Zero || SetLayeredWindowAttributes(hwnd,0,255,2)) && Place();
    }
    internal bool Attach(IntPtr view,Rectangle original) {
        if(Active || !Discover())return false;
        hwnd=view; oldRect=original;
        style=GetWindowLong(hwnd,STYLE);extra=GetWindowLong(hwnd,EXSTYLE);
        ShowWindow(hwnd,0);
        SetWindowLong(hwnd,STYLE,(style&~(WS_POPUP|0x10000000))|WS_CHILD);
        Active=true;
        if(!Bind()){
            Detach();
            return false;
        }
        return true;
    }
    internal bool Place() {
        if(!Valid)return false;
        Bounds=Screen.PrimaryScreen.Bounds;
        var point=Bounds.Location;
        if(!ScreenToClient(parent,ref point))return false;
        Corners(hwnd,false);
        return SetWindowPos(hwnd,after,point.X,point.Y,Bounds.Width,Bounds.Height,NOFOCUS|FRAME|SHOW);
    }
    internal void Detach(bool restore=true) {
        if(!Active)return;
        Active=false;
        ShowWindow(hwnd,0);
        SetParent(hwnd,IntPtr.Zero);
        SetWindowLong(hwnd,STYLE,style&~0x10000000);
        SetWindowLong(hwnd,EXSTYLE,extra);
        Corners(hwnd,true);
        if(restore)SetWindowPos(hwnd,IntPtr.Zero,oldRect.Left,oldRect.Top,oldRect.Width,oldRect.Height,FRAME|SHOW);
        if(IsWindow(parent))InvalidateRect(parent,IntPtr.Zero,true);
        parent=after=IntPtr.Zero;
    }
}
}
