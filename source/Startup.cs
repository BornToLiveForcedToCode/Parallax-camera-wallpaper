using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;

namespace Orbita {
// Per-user interactive logon only. No password, service or elevated account.
internal static class EarlyLogin {
    const string Argument="--wallpaper";
    static string Name {get {return "Orbita Wallpaper "+WindowsIdentity.GetCurrent().User.Value;}}
    static dynamic Scheduler(){
        dynamic s=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service",true));
        s.Connect();
        return s;
    }
    static bool Owned(dynamic task,string exe){
        dynamic a=task.Definition.Actions;
        return a.Count==1 && a[1].Type==0 &&
            String.Equals((string)a[1].Path,exe,StringComparison.OrdinalIgnoreCase) &&
            (string)a[1].Arguments==Argument;
    }
    internal static bool Enabled(string exe){
        try {
            dynamic task=Scheduler().GetFolder(@"\").GetTask(Name);
            return Owned(task,exe) && task.Enabled;
        }catch(COMException){return false;}
        catch(FileNotFoundException){return false;}
        catch(UnauthorizedAccessException){return false;}
    }
    internal static bool TryEnable(string exe){
        try{
            dynamic service=Scheduler();
            dynamic folder=service.GetFolder(@"\");
            dynamic d=service.NewTask(0);
            string user=WindowsIdentity.GetCurrent().Name;
            d.RegistrationInfo.Description="Орбита — запуск обоев при входе в Windows";
            d.Principal.UserId=user;
            d.Principal.LogonType=3; // TASK_LOGON_INTERACTIVE_TOKEN
            d.Principal.RunLevel=0;
            d.Settings.DisallowStartIfOnBatteries=false;
            d.Settings.StopIfGoingOnBatteries=false;
            d.Settings.ExecutionTimeLimit="PT0S";
            d.Settings.MultipleInstances=2;
            dynamic trigger=d.Triggers.Create(9); // TASK_TRIGGER_LOGON
            trigger.UserId=user;
            dynamic action=d.Actions.Create(0);
            action.Path=exe;
            action.WorkingDirectory=Path.GetDirectoryName(exe);
            action.Arguments=Argument;
            // CREATE only. Never replace another entry.
            dynamic created=folder.RegisterTaskDefinition(Name,d,2,user,null,3,null);
            return Owned(created,exe) && created.Enabled;
        }catch(Exception){return false;} // Standard Startup shortcut remains available.
    }
    internal static void Disable(string exe){
        if(!Enabled(exe))return;
        dynamic folder=Scheduler().GetFolder(@"\");
        if(Owned(folder.GetTask(Name),exe))folder.DeleteTask(Name,0);
    }
}

// Only JPEGs from the 3D canvas are accepted. Windows owns the wallpaper
// before Explorer starts this process, and after the live scene is closed.
internal static class LoginFrame {
    static readonly string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Orbita","Background");
    static readonly string a=Path.Combine(dir,"Scene-A.jpg"),b=Path.Combine(dir,"Scene-B.jpg");
    static readonly string prior=Path.Combine(dir,"Previous.txt"),backup=Path.Combine(dir,"Previous.jpg");
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool SystemParametersInfo(uint action,uint param,StringBuilder buffer,uint flags);
    [DllImport("user32.dll",EntryPoint="SystemParametersInfoW",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool Change(uint action,uint param,string file,uint flags);
    static string Current(){
        var value=new StringBuilder(32768);
        if(!SystemParametersInfo(0x73,(uint)value.Capacity,value,0))throw new IOException("Wallpaper read failed");
        return value.ToString();
    }
    static bool Same(string x,string y){return String.Equals(x,y,StringComparison.OrdinalIgnoreCase);}
    static bool Mine(string path){return Same(path,a)||Same(path,b);}
    internal static bool Active(){return Mine(Current());}
    static void Set(string path){
        if(!Change(0x14,0,path,3))throw new IOException("Wallpaper update failed");
    }
    internal static void Restore(){
        if(!Active())return;
        string old=File.ReadAllText(prior);
        if(!String.IsNullOrEmpty(old) && !File.Exists(old))old=backup;
        if(!String.IsNullOrEmpty(old)&&!File.Exists(old))throw new IOException("Previous wallpaper unavailable");
        Set(old);
    }
    internal static bool Apply(byte[] jpeg,bool optIn){
        if(jpeg.Length<1000||jpeg.Length>12000000||jpeg[0]!=255||jpeg[1]!=216)throw new InvalidDataException();
        using(var data=new MemoryStream(jpeg))
        using(var image=Image.FromStream(data,false,true)){
            if(image.Width<320 || image.Height<200 || image.Width*1L*image.Height>9000000 ||
               image.RawFormat.Guid!=System.Drawing.Imaging.ImageFormat.Jpeg.Guid)throw new InvalidDataException();
        }
        var old=Current();
        // If the user picked a different Windows wallpaper, respect it.
        if(!optIn && !Mine(old))return false;
        Directory.CreateDirectory(dir);
        if(!Mine(old)){
            string cached=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "Microsoft","Windows","Themes","TranscodedWallpaper");
            if(File.Exists(cached))File.Copy(cached,backup,true);
            else if(File.Exists(old))File.Copy(old,backup,true);
            File.WriteAllText(prior,old);
        }
        var target=Same(old,a)?b:a;
        File.WriteAllBytes(target,jpeg);
        if(!Same(Current(),old))return false;
        Set(target);
        return Active();
    }
}
}
