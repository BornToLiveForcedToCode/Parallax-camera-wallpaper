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
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w,out Edges rect);
    [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr w,IntPtr rgn);
    [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr w,out uint key,out byte opacity,out uint flags);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
    [DllImport("gdi32.dll")] static extern bool SetRectRgn(IntPtr region,int l,int t,int r,int b);
    [DllImport("gdi32.dll")] static extern int OffsetRgn(IntPtr region,int x,int y);
    [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dest,IntPtr a,IntPtr b,int op);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr value);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w,System.Text.StringBuilder name,int max);
    [StructLayout(LayoutKind.Sequential)] struct Edges {public int Left, Top, Right, Bottom;}
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int how);
    [DllImport("user32.dll")] static extern bool InvalidateRect(IntPtr window,IntPtr rect,bool erase);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,uint msg,IntPtr wParam,IntPtr lParam);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window,int attr,ref int value,int count);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int attr,out int value,int count);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int attr,out Edges value,int count);
    const int STYLE=-16, EXSTYLE=-20, WS_CHILD=0x40000000, WS_POPUP=unchecked((int)0x80000000);
    const int LAYERED=0x80000, TOOL=0x80, APP=0x40000, NOACTIVATE=0x08000000;
    const uint NOFOCUS=0x0010, FRAME=0x0020, SHOW=0x0040;
    IntPtr parent, after, hwnd, lastForeground;
    int lastScan;
    bool covered;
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
    const int Cloaked=14, FrameBounds=9, Transparent=0x20;
    const int EmptyRegion=1, Intersect=1, Subtract=4;
    static bool OpaqueWindow(IntPtr w,Rectangle area,System.Text.StringBuilder name,IntPtr mask,IntPtr shape) {
        Edges raw,r;
        if(!IsWindowVisible(w) || IsIconic(w) || !GetWindowRect(w,out raw) ||
           raw.Right<=area.Left || raw.Left>=area.Right || raw.Bottom<=area.Top || raw.Top>=area.Bottom)return false;
        int ex=GetWindowLong(w,EXSTYLE);
        if((ex&Transparent)!=0)return false;
        if((ex&LAYERED)!=0){
            uint key,flags;
            byte opacity;
            // Per-pixel alpha, a colour key or partial opacity may reveal the wallpaper.
            if(!GetLayeredWindowAttributes(w,out key,out opacity,out flags) ||
               (flags&1)!=0 || ((flags&2)!=0 && opacity<255))return false;
        }
        int cloaked;
        if(DwmGetWindowAttribute(w,Cloaked,out cloaked,4)==0 && cloaked!=0)return false;
        if(GetClassName(w,name,name.Capacity)==0)return false;
        switch(name.ToString()){
          case "Progman":case "WorkerW":case "SHELLDLL_DefView":case "Shell_TrayWnd":
          case "Shell_SecondaryTrayWnd":case "tooltips_class32":case "SysShadow":return false;
        }
        // GetWindowRect includes invisible resize borders. Use DWM's visible
        // frame so two close windows do not cover a real gap between them.
        if(DwmGetWindowAttribute(w,FrameBounds,out r,16)!=0)r=raw;
        if(r.Left>=r.Right||r.Top>=r.Bottom)return false;
        if(IsZoomed(w) && r.Left<=area.Left+8 && r.Top<=area.Top+8 &&
            r.Right>=area.Right-8 && r.Bottom>=area.Bottom-8){
            r.Left=area.Left;r.Top=area.Top;r.Right=area.Right;r.Bottom=area.Bottom;
        }
        if(!SetRectRgn(mask,r.Left,r.Top,r.Right,r.Bottom))return false;
        int kind=GetWindowRgn(w,shape);
        if(kind==0)return true; // No custom window region.
        return kind!=EmptyRegion && OffsetRgn(shape,raw.Left,raw.Top)>0 &&
               CombineRgn(mask,mask,shape,Intersect)>EmptyRegion;
    }
    internal static bool AreaCovered(Rectangle area,IntPtr desktopRoot,IntPtr wallpaper){
        if(area.Width<=0 || area.Height<=0)return false;
        IntPtr open=CreateRectRgn(area.Left,area.Top,area.Right,area.Bottom);
        IntPtr mask=CreateRectRgn(0,0,0,0),shape=CreateRectRgn(0,0,0,0);
        try{
            if(open==IntPtr.Zero||mask==IntPtr.Zero||shape==IntPtr.Zero)return false;
            var name=new System.Text.StringBuilder(96);
            bool full=false;
            EnumWindows(delegate(IntPtr w,IntPtr ignored){
                if(w==desktopRoot)return false;
                if(w==wallpaper || !OpaqueWindow(w,area,name,mask,shape))return true;
                int result=CombineRgn(open,open,mask,Subtract);
                full=result==EmptyRegion;
                return result>EmptyRegion; // stop on full coverage or GDI error
            },IntPtr.Zero);
            return full;
        }finally{
            if(open!=IntPtr.Zero)DeleteObject(open);
            if(mask!=IntPtr.Zero)DeleteObject(mask);
            if(shape!=IntPtr.Zero)DeleteObject(shape);
        }
    }
    internal bool Covered() {
        lastForeground=GetForegroundWindow();
        lastScan=Environment.TickCount;
        return covered=AreaCovered(Screen.PrimaryScreen.WorkingArea,parent,hwnd);
    }
    internal bool PollCover(){
        // Check focus changes immediately, including Win+D. Throttle full
        // enumerations while a window is being dragged or the mouse moves.
        if(lastForeground==GetForegroundWindow() &&
           unchecked((uint)(Environment.TickCount-lastScan))<(covered?65u:160u))return covered;
        return Covered();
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
        parent=after=IntPtr.Zero;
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
