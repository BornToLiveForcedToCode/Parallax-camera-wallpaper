using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Орбита")]
[assembly: AssemblyProduct("Орбита")]
[assembly: AssemblyDescription("Объёмные обои с отслеживанием головы")]
[assembly: AssemblyVersion("2.24.0.0")]

namespace Orbita {
internal static class LoginShortcut {
    const string Argument="--wallpaper";
    static string FileName {
        get {
            var dir=Environment.GetFolderPath(Environment.SpecialFolder.Startup);
            if(String.IsNullOrEmpty(dir))throw new DirectoryNotFoundException();
            return Path.Combine(dir,"Orbita Wallpaper.lnk");
        }
    }
    static bool ShortcutEnabled() {
        if(!File.Exists(FileName))return false;
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
        dynamic link=shell.CreateShortcut(FileName);
        return String.Equals((string)link.TargetPath,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase)
            && (string)link.Arguments==Argument;
    }
    internal static bool Enabled() {
        return ShortcutEnabled() || EarlyLogin.Enabled(Application.ExecutablePath);
    }
    internal static void Set(bool enable) {
        if(!enable){
            EarlyLogin.Disable(Application.ExecutablePath);
            if(ShortcutEnabled())File.Delete(FileName);
            return;
        }
        if(Enabled() || EarlyLogin.TryEnable(Application.ExecutablePath))return;
        if(File.Exists(FileName))throw new IOException("Shortcut name in use");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
        dynamic link=shell.CreateShortcut(FileName);
        link.TargetPath=Application.ExecutablePath;
        link.Arguments=Argument;
        link.WorkingDirectory=Application.StartupPath;
        link.Description="Орбита — последняя сцена на рабочем столе";
        link.Save();
        if(!Enabled())throw new IOException("Cannot verify shortcut");
    }
}
internal sealed partial class Viewer : Form {
    const string Origin="https://orbita.localhost/";
    readonly string Page;
    Task<CoreWebView2Environment> warmup;
    Task<bool> loginProbe;
    string savedView;
    readonly Desktop desktop=new Desktop();
    readonly Explosion explosion=new Explosion();
    WebView2 view=new WebView2();
    readonly NotifyIcon icon=new NotifyIcon();
    readonly Timer pulse=new Timer();
    readonly ContextMenuStrip menu=new ContextMenuStrip();
    readonly System.Threading.EventWaitHandle wake;
    ToolStripItem center, mouse, cameraSwitch, demo;
    readonly ToolStripMenuItem returnLast=new ToolStripMenuItem("С последнего ракурса");
    readonly ToolStripMenuItem returnCenter=new ToolStripMenuItem("Из центра");
    Rectangle normal, beforeFull;
    bool full, maximized, ready, closing, covered;
    string mode="mouse";
    int countdown, attempts;
    bool background,toolWindow;
    bool frameBusy;
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct InputTime { public uint size, time; }
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool GetLastInputInfo(ref InputTime info);
    InputTime activity=new InputTime{size=8};
    bool sleeping,waitForPointer;
    bool suspended,locked,rebuilding,broken;
    DateTime lastTick=DateTime.UtcNow,ackBy,retryBy,nextRepair,lastRebuild;
    DateTime hiddenSince;
    bool trimmed;
    int rebuildCount;
    Point lastPoint=new Point(-999999,-999999);
    CoreWebView2 Web {get {return view.CoreWebView2;}}

    readonly bool distanceSetup;
    bool openEditor;
    internal Viewer(System.Threading.EventWaitHandle instance,bool startPinned,bool calibrate=false,bool edit=false) {
        Page=Origin+"index.html?v=224"+(startPinned?"&desktop=1":"");
        warmup=OpenEnvironment();
        loginProbe=Task.Run(()=>LoginShortcut.Enabled());
        distanceSetup=calibrate;
        openEditor=edit;
        wake=instance;
        Text="Орбита";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.None;
        AutoScaleMode=AutoScaleMode.None;
        StartPosition=FormStartPosition.Manual;
        BackColor=Color.FromArgb(13,17,23);
        var area=Screen.PrimaryScreen.WorkingArea;
        float dpi;
        using(var g=Graphics.FromHwnd(IntPtr.Zero))dpi=g.DpiX/96f;
        int width=(int)Math.Min(1190*dpi,Math.Min(area.Width*.93,(area.Height*.93-146*dpi)*1.84));
        width=Math.Min(area.Width,Math.Max(width,(int)(780*dpi)));
        int height=(int)Math.Min(area.Height*.94,width/1.85+162*dpi);
        Bounds=normal=new Rectangle(area.Left+(area.Width-width)/2,area.Top+(area.Height-height)/2,width,height);
        background=startPinned;
        if(background){
            toolWindow=true;
            var screen=Screen.PrimaryScreen.Bounds;
            Bounds=new Rectangle(SystemInformation.VirtualScreen.Left-screen.Width-64,screen.Top,screen.Width,screen.Height);
        }
        view.Dock=DockStyle.Fill;
        view.DefaultBackgroundColor=BackColor;
        Controls.Add(view);
        icon.Icon=Icon;
        icon.Text="Орбита";
        menu.Items.Add("Вернуться в окно",null,delegate{Preview();});
        menu.Items.Add("Редактор обоев",null,delegate{Preview();Post("editor");});
        center=menu.Items.Add("Задать центр",null,delegate{Post("center");});
        var returnView=new ToolStripMenuItem("При возврате");
        returnLast.Click+=delegate{Post("return-last");};
        returnCenter.Click+=delegate{Post("return-center");};
        returnView.DropDownItems.Add(returnLast);
        returnView.DropDownItems.Add(returnCenter);
        menu.Items.Add(returnView);
        cameraSwitch=menu.Items.Add("Выключить камеру",null,delegate{
            if(mode=="camera")Post("camera-off");
            else if(mode=="off")Post("camera-on");
        });
        mouse=menu.Items.Add("Управление мышью",null,delegate{Post("mouse");});
        demo=menu.Items.Add("Демо",null,delegate{Post("demo");});
        menu.Items.Add("Следующая сцена",null,delegate{Post("next");});
        menu.Items.Add("Предыдущая сцена",null,delegate{Post("prev");});
        menu.Items.Add("Отладка трекинга",null,delegate{Post("debug");});
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Выключить обои и выйти",null,delegate{Close();});
        icon.ContextMenuStrip=menu;
        icon.MouseDoubleClick+=delegate(object s,MouseEventArgs e){if(e.Button==MouseButtons.Left)Preview();};
        pulse.Interval=250;
        pulse.Tick+=Tick;
        Shown+=Init;
        SystemEvents.PowerModeChanged+=PowerChanged;
        SystemEvents.SessionSwitch+=SessionChanged;
        Resize+=delegate{if(ready&&!desktop.Active)Post(WindowState==FormWindowState.Minimized?"hide":"show");};
    }
    protected override bool ShowWithoutActivation {get{return background;}}
    protected override void OnLoad(EventArgs e){
        base.OnLoad(e);
        if(toolWindow)Desktop.Taskbar(Handle,false);
    }
    async void StartupSetting(bool? enable=null,bool launch=false){
        try{
            var owner=view;
            var check=loginProbe;
            loginProbe=null;
            if(check==null || enable.HasValue)check=Task.Run(delegate{
                if(enable.HasValue)LoginShortcut.Set(enable.Value);
                return LoginShortcut.Enabled();
            });
            bool enabled=await check;
            if(closing||owner!=view)return;
            Post(enabled?"login-on":"login-off");
            if(launch && enabled && desktop.Active)Post("login-start");
        }catch(Exception){
            Post("login-error");
        }
    }
    static async Task<CoreWebView2Environment> OpenEnvironment(){
        var local=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Orbita","Profile");
        var settings=new CoreWebView2EnvironmentOptions();
        settings.AdditionalBrowserArguments="--disable-features=CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-renderer-backgrounding";
        return await CoreWebView2Environment.CreateAsync(null,local,settings);
    }
    async void Init(object sender,EventArgs e) {
        var owner=view;
        Desktop.Corners(Handle,true);
        try{
            var root=Path.Combine(Application.StartupPath,"scene");
            if(!File.Exists(Path.Combine(root,"index.html")))throw new FileNotFoundException("Не найдена папка scene рядом с Orbita.exe.");
            var pending=warmup??OpenEnvironment();
            warmup=null;
            var env=await pending;
            if(closing || owner!=view)return;
            await view.EnsureCoreWebView2Async(env);
            if(closing || owner!=view)return;
            var prefs=Web.Settings;
            prefs.AreDefaultContextMenusEnabled=false;
            prefs.AreDevToolsEnabled=false;
            prefs.IsStatusBarEnabled=false;
            prefs.AreBrowserAcceleratorKeysEnabled=false;
            prefs.IsZoomControlEnabled=false;
            prefs.IsPinchZoomEnabled=false;
            prefs.AreHostObjectsAllowed=false;
            Web.SetVirtualHostNameToFolderMapping("orbita.localhost",root,CoreWebView2HostResourceAccessKind.Deny);
            Web.NavigationStarting+=(s,a)=>{a.Cancel=a.Uri!=Page;};
            Web.NewWindowRequested+=(s,a)=>{a.Handled=true;};
            Web.PermissionRequested+=(s,a)=>{
                a.SavesInProfile=false;
                a.State=(a.PermissionKind==CoreWebView2PermissionKind.Camera &&
                    a.Uri.StartsWith(Origin,StringComparison.Ordinal) && mode=="camera")
                    ?CoreWebView2PermissionState.Allow:CoreWebView2PermissionState.Deny;
            };
            Web.WebMessageReceived+=(s,a)=>{
                if(a.Source!=Page || closing || owner!=view)return;
                var msg=a.TryGetWebMessageAsString();
                if(msg=="mode:camera"){Command(msg);return;}
                BeginInvoke(new Action(delegate {if(!closing && owner==view)Command(msg);}));
            };
            Web.NavigationCompleted+=(s,a)=>{ if(!a.IsSuccess && !closing && owner==view)broken=true; };
            Web.ProcessFailed+=(s,a)=>{
                if(!closing && (a.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    a.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited))
                    if(owner==view)broken=true;
            };
            if(rebuilding && savedView!=null && (mode=="camera" || mode=="off")){
                await Web.AddScriptToExecuteOnDocumentCreatedAsync("window.orbitaView="+savedView+";");
                if(closing||owner!=view)return;
            }
            Web.Navigate(Page);
            pulse.Start();
        }catch(Exception ex) {
            if(!closing && owner==view){
                if(rebuilding){broken=true;nextRepair=DateTime.UtcNow.AddSeconds(2);}
                else Fail("Проверьте, что файлы приложения находятся вместе и установлен Microsoft Edge WebView2 Runtime.\n\n"+ex.Message);
            }
        }
    }
    void Post(string text) {
        if(closing||broken)return;
        if(text=="hide" || text=="resume-hidden")hiddenSince=DateTime.UtcNow;
        if(text=="show" || text=="resume"){
            hiddenSince=DateTime.MinValue;
            if(trimmed)MemoryTarget(false);
        }
        try{if(Web!=null)Web.PostWebMessageAsString(text);}
        catch(InvalidOperationException){broken=true;}
        catch(System.Runtime.InteropServices.COMException){broken=true;}
    }
    void MemoryTarget(bool low){
        trimmed=low;
        try{
            Web.MemoryUsageTargetLevel=low?CoreWebView2MemoryUsageTargetLevel.Low:CoreWebView2MemoryUsageTargetLevel.Normal;
        }catch(NotImplementedException){} // Older WebView2 runtimes.
        catch(InvalidOperationException){broken=true;}
        catch(System.Runtime.InteropServices.COMException){}
    }
    void PowerChanged(object sender,PowerModeChangedEventArgs e){
        if(e.Mode==PowerModes.StatusChange||closing)return;
        BeginInvoke(new Action(delegate{if(!closing)SetPower(e.Mode==PowerModes.Suspend,false);}));
    }
    void SessionChanged(object sender,SessionSwitchEventArgs e){
        if(closing || (e.Reason!=SessionSwitchReason.SessionLock && e.Reason!=SessionSwitchReason.SessionUnlock))return;
        BeginInvoke(new Action(delegate{if(!closing)SetPower(e.Reason==SessionSwitchReason.SessionLock,true);}));
    }
    void SetPower(bool pause,bool session){
        if(session)locked=pause;else suspended=pause;
        lastTick=DateTime.UtcNow;
        if(locked||suspended){
            explosion.Cancel();
            ackBy=DateTime.MinValue;
            Post("suspend");return;
        }
        attempts=countdown=0;
        retryBy=lastTick.AddSeconds(45);
        nextRepair=DateTime.MinValue;
        if(desktop.Active){
            if(desktop.Valid)desktop.Place();
            else desktop.Reconnect();
            covered=desktop.Covered();
            icon.Visible=false;icon.Visible=true;
        }
        if(ready){
            ackBy=lastTick.AddSeconds(6);
            Post(covered||WindowState==FormWindowState.Minimized?"resume-hidden":"resume");
        }
    }
    void Rebuild(){
        explosion.Cancel();
        var now=DateTime.UtcNow;
        if((now-lastRebuild).TotalSeconds>90)rebuildCount=0;
        if(++rebuildCount>3){Fail("Не удалось восстановить WebView2. Запустите «Орбиту» повторно.");return;}
        lastRebuild=now;ackBy=now.AddSeconds(20);
        rebuilding=true;ready=broken=false;
        trimmed=false;
        var old=view;
        view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=BackColor};
        Controls.Remove(old);
        old.Dispose();
        Controls.Add(view);
        Init(this,EventArgs.Empty);
    }
    void Fail(string error) {
        if(closing)return;
        if(desktop.Active)Preview();
        MessageBox.Show(this,error,Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        Close();
    }
    async void BackgroundSetting(string cmd){
        if(frameBusy)return;
        frameBusy=true;
        try{
            bool active=await Task.Run(delegate {
                if(cmd=="backdrop-restore")LoginFrame.Restore();
                else if(cmd!="backdrop-query"){
                    int split=cmd.IndexOf(' ');
                    if(split<0 || cmd.Length>16000100)throw new InvalidDataException();
                    return LoginFrame.Apply(Convert.FromBase64String(cmd.Substring(split+1)),cmd.StartsWith("backdrop-enable ",StringComparison.Ordinal));
                }
                return LoginFrame.Active();
            });
            Post(active?"backdrop-on":"backdrop-off");
        }catch(Exception){Post("backdrop-error");}
        finally{frameBusy=false;}
    }
    async void SoundCommand(string cmd){
        var owner=view;
        try{
            if(cmd=="fx-outputs"){
                string outputs=await Task.Run(()=>Explosion.Outputs());
                if(!closing && owner==view)Post("fx-outputs "+outputs);
                return;
            }
            if(cmd=="fx-stop"){explosion.Cancel();return;}
            if(!ready||closing||suspended||locked||desktop.Active)return;
            var parts=cmd.Split(new[]{' '},3);
            int volume;
            if(parts.Length!=3||parts[0]!="fx-play"||parts[2].Length>64||
                !Int32.TryParse(parts[1],out volume)||volume<1||volume>100)return;
            var file=Path.Combine(Application.StartupPath,"scene","explode.wav");
            int ticket=explosion.Cancel();
            await Task.Run(()=>explosion.Play(ticket,file,volume,parts[2]));
        }catch(Exception){
            if(!closing && owner==view)Post("fx-error");
        }
    }
    void Command(string cmd) {
        if(cmd.StartsWith("fx-",StringComparison.Ordinal)){SoundCommand(cmd);return;}
        if(cmd=="backdrop-query" || cmd=="backdrop-restore" ||
           cmd.StartsWith("backdrop-enable ",StringComparison.Ordinal) ||
           cmd.StartsWith("backdrop-update ",StringComparison.Ordinal)){
            BackgroundSetting(cmd);return;
        }
        if(cmd.StartsWith("view ",StringComparison.Ordinal)){
            var a=cmd.Split(' ');
            var xyz=new double[3];
            if(a.Length!=4)return;
            for(int i=0;i<3;i++){
                if(!Double.TryParse(a[i+1],NumberStyles.Float,CultureInfo.InvariantCulture,out xyz[i]) ||
                   Double.IsNaN(xyz[i]) || Math.Abs(xyz[i])>500)return;
            }
            savedView=String.Format(CultureInfo.InvariantCulture,"{{x:{0:R},y:{1:R},z:{2:R}}}",xyz[0],xyz[1],xyz[2]);
            return;
        }
        if(distanceSetup && cmd.StartsWith("range-ok ",StringComparison.Ordinal)){
            Console.WriteLine(cmd);
            Environment.ExitCode=0;
            return;
        }
        switch(cmd) {
          case "return:last":case "return:center":
            returnLast.Checked=cmd=="return:last";
            returnCenter.Checked=cmd=="return:center";
            break;
          case "range-finish":case "range-cancel":
            if(distanceSetup)Close();
            break;
          case "ready":
            ready=true;ackBy=DateTime.MinValue;
            if(!background)StartupSetting();
            BackgroundSetting("backdrop-query");
            if(distanceSetup)Post("calibrate-distance");
            if(openEditor){openEditor=false;Post("editor");}
            if(rebuilding){
                rebuilding=false;
                if(desktop.Active)Post("desktop");
                else if(full)Post("full");
                else Post("preview");
                if(suspended||locked)Post("suspend");
                else if(covered||WindowState==FormWindowState.Minimized)Post("hide");
                if(mode=="camera")Post("restore-camera");
                else if(mode=="off")Post("camera-off");
                else if(mode=="demo")Post("demo");
            }
            if(background){attempts=120;Pin();}
            break;
          case "reload":broken=true;break;
          case "awake":ackBy=DateTime.MinValue;break;
          case "login-enable":StartupSetting(true);break;
          case "login-disable":StartupSetting(false);break;
          case "graphics-error":ready=false;if(background)Preview();break;
          case "exit":Close();break;
          case "drag":if(!maximized&&!full&&!desktop.Active)Desktop.Drag(Handle);break;
          case "minimize":if(!desktop.Active)WindowState=FormWindowState.Minimized;break;
          case "maximize":
            if(!desktop.Active&&!full) {
                if(!maximized)normal=Bounds;
                Bounds=maximized?normal:Screen.FromControl(this).WorkingArea;
                maximized=!maximized;
                Desktop.Corners(Handle,!maximized);
            }
            break;
          case "fullscreen":
            if(!desktop.Active){
                if(!full)beforeFull=Bounds;
                Bounds=full?beforeFull:Screen.FromControl(this).Bounds;
                full=!full;
                Desktop.Corners(Handle,!full&&!maximized);
                Post(full?"full":"preview");
            }
            break;
          case "apply":
            if(ready&&!desktop.Active&&!full)Pin();
            break;
          case "camera-error":
            icon.ShowBalloonTip(5000,"Орбита","Камера недоступна. Повторите включение через меню.",ToolTipIcon.Warning);
            break;
          case "mode:camera":case "mode:mouse":case "mode:demo":case "mode:off":
            waitForPointer=cmd=="mode:mouse" && (mode=="camera" || mode=="off" || waitForPointer);
            sleeping=false;
            mode=cmd.Substring(5);
            RefreshTray();
            break;
          case "state:sleep":
            sleeping=mode=="camera" && GetLastInputInfo(ref activity);
            icon.Text="Орбита • Камера спит";break;
          case "state:starting":sleeping=false;icon.Text="Орбита • Запуск камеры";break;
          case "state:found": icon.Text="Орбита • Голова в кадре";break;
          case "state:search":icon.Text="Орбита • Поиск лица";break;
          case "state:calibrate":icon.Text="Орбита • Калибровка";break;
        }
    }
    void RefreshTray() {
        center.Visible=mode=="camera";
        cameraSwitch.Visible=mode=="camera" || mode=="off";
        cameraSwitch.Text=mode=="off"?"Включить камеру":"Выключить камеру";
        mouse.Enabled=mode!="mouse";
        demo.Enabled=mode!="demo";
        pulse.Interval=desktop.Active?(mode=="mouse"&&!covered?16:mode=="camera"?40:65):200;
        lastPoint=waitForPointer?Cursor.Position:new Point(-999999,-999999);
        if(mode!="camera")icon.Text=mode=="demo"?"Орбита • Демо":mode=="off"?"Орбита • Камера выключена":"Орбита • Управление мышью";
    }
    void Pin() {
        if(!desktop.Attach(Handle,background?normal:Bounds)){
            if(background && --attempts>0)return;
            if(background)Preview();
            Post("desktop-error");return;
        }
        attempts=0;
        Post("desktop");
        covered=desktop.Covered();
        Post(covered?"hide":"show");
        RefreshTray();
        icon.Visible=true;
        if(background){
            background=false;
            StartupSetting(null,true);
            return;
        }
        icon.ShowBalloonTip(5000,"Орбита","Чтобы вернуться в окно, дважды нажмите значок «Орбиты» рядом с часами.",ToolTipIcon.Info);
    }
    void Preview() {
        bool waiting=background;
        background=false;
        attempts=0;
        if(desktop.Active){
            desktop.Detach();
            icon.Visible=false;
            pulse.Interval=250;
            covered=false;
            Post("show");
            Post("preview");
            Desktop.Corners(Handle,!maximized);
        }
        if(waiting){Bounds=normal;Post("preview");StartupSetting();}
        if(toolWindow){Desktop.Taskbar(Handle,true);toolWindow=false;}
        if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
        if(!SystemInformation.VirtualScreen.IntersectsWith(Bounds))Bounds=Screen.PrimaryScreen.WorkingArea;
        Activate();
        view.Focus();
    }
    void Tick(object sender,EventArgs e) {
        if(closing)return;
        var now=DateTime.UtcNow;
        if(!locked && (now-lastTick).TotalSeconds>12)SetPower(false,false);
        lastTick=now;
        if(suspended||locked)return;
        if(ackBy!=DateTime.MinValue && now>ackBy)broken=true;
        if(broken){if(now>=nextRepair)Rebuild();return;}
        if(desktop.Active){
            bool hidden=desktop.PollCover();
            if(hidden!=covered){
                covered=hidden;
                Post(covered?"hide":"show");
                RefreshTray();
            }
        }
        if(countdown<=0){
            countdown=300;
            if(ready && !trimmed && hiddenSince!=DateTime.MinValue && (now-hiddenSince).TotalSeconds>=10)
                MemoryTarget(true);
            if(wake.WaitOne(0))Preview();
            if(background && ready)Pin();
            if(desktop.Active && now>=nextRepair){
                if(desktop.Maintain() || desktop.Reconnect())attempts=0;
                else if(++attempts>=12 && now>=retryBy){
                    Preview();
                    Post("desktop-error");
                }else nextRepair=now.AddMilliseconds(950);
            }
        }
        if(sleeping && !covered && WindowState!=FormWindowState.Minimized){
            uint last=activity.time;
            if(GetLastInputInfo(ref activity) && last!=activity.time)Post("activity");
        }
        countdown-=pulse.Interval;
        if(!desktop.Active||mode!="mouse"||!ready||covered)return;
        var p=Cursor.Position;
        if(p==lastPoint)return;
        waitForPointer=false;
        lastPoint=p;
        var b=desktop.Bounds;
        double x=0,y=0;
        if(b.Contains(p)) {
            x=2.0*(p.X-b.Left)/b.Width-1.0;
            y=1.0-2.0*(p.Y-b.Top)/b.Height;
        }
        Web.PostWebMessageAsJson(String.Format(CultureInfo.InvariantCulture,"[{0:F5},{1:F5}]",x,y));
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        closing=true;
        explosion.Cancel();
        SystemEvents.PowerModeChanged-=PowerChanged;
        SystemEvents.SessionSwitch-=SessionChanged;
        pulse.Stop();
        icon.Visible=false;
        if(desktop.Active)desktop.Detach(false);
        view.Dispose();
        icon.Dispose();
        menu.Dispose();
        pulse.Dispose();
        base.OnFormClosing(e);
    }
}
internal static class Program {
    [STAThread]
    static void Main(string[] args){
        bool background=args.Length==1 && args[0]=="--wallpaper";
        bool calibrate=args.Length==1 && args[0]=="--calibrate";
        bool edit=args.Length==1 && args[0]=="--editor";
        if(calibrate)Environment.ExitCode=2;
        bool first;
        using(var wake=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,
            @"Local\OrbitaWallpaper.Open.v1",out first)){
            if(!first){if(!background)wake.Set();return;}
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {Application.Run(new Viewer(wake,background,calibrate,edit));}
            catch(Exception ex){MessageBox.Show("Не удалось открыть приложение.\n"+ex.Message,"Орбита");}
        }
    }
}
}
