using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace Orbita {
// Short, on-demand PCM playback. The mixer and endpoint volumes are read
// neither for gain nor for routing. WAVE_MAPPER follows the Windows default.
internal sealed class Explosion {
    const uint Mapper=0xffffffff;
    const int Done=1;
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct Caps {
        public ushort maker,product;
        public uint version;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string name;
        public uint formats;
        public ushort channels,reserved;
        public uint support;
    }
    [StructLayout(LayoutKind.Sequential,Pack=2)]
    struct Format {
        public ushort pcm,channels;
        public uint rate,bytes;
        public ushort align,bits,extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Header {
        public IntPtr data;
        public uint length,recorded;
        public UIntPtr user;
        public uint flags,loops;
        public IntPtr next,reserved;
    }
    [DllImport("winmm.dll")] static extern uint waveOutGetNumDevs();
    [DllImport("winmm.dll",CharSet=CharSet.Unicode)] static extern uint waveOutGetDevCapsW(UIntPtr id,out Caps caps,int bytes);
    [DllImport("winmm.dll")] static extern uint waveOutOpen(out IntPtr handle,uint id,ref Format format,IntPtr callback,IntPtr instance,uint flags);
    [DllImport("winmm.dll")] static extern uint waveOutPrepareHeader(IntPtr handle,IntPtr buffer,int size);
    [DllImport("winmm.dll")] static extern uint waveOutWrite(IntPtr handle,IntPtr buffer,int size);
    [DllImport("winmm.dll")] static extern uint waveOutUnprepareHeader(IntPtr handle,IntPtr buffer,int size);
    [DllImport("winmm.dll")] static extern uint waveOutReset(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint waveOutClose(IntPtr handle);

    static string Name(uint index) {
        Caps dev;
        if(waveOutGetDevCapsW((UIntPtr)index,out dev,Marshal.SizeOf(typeof(Caps)))!=0)return "";
        return (dev.name??"").Replace('\n',' ').Replace('\r',' ');
    }
    internal static string Outputs(){
        var names=new string[waveOutGetNumDevs()];
        for(uint i=0;i<names.Length;i++)names[i]=Name(i);
        return String.Join("\n",names);
    }
    static uint FindOutput(string name){
        if(String.IsNullOrEmpty(name))return Mapper;
        var count=waveOutGetNumDevs();
        for(uint i=0;i<count;i++)if(name==Name(i))return i;
        throw new IOException("Output disconnected");
    }

    // This app ships a fixed 44-byte RIFF header, stereo PCM16 at 44100 Hz.
    internal static byte[] Samples(string file,int volume){
        if(volume<1||volume>100)throw new ArgumentOutOfRangeException("volume");
        var length=new FileInfo(file).Length;
        if(length<48||length>400000)throw new InvalidDataException();
        var wav=File.ReadAllBytes(file);
        if(wav.Length!=length || wav.Length%4!=0 ||
           BitConverter.ToUInt32(wav,0)!=0x46464952 || BitConverter.ToUInt32(wav,8)!=0x45564157 ||
           BitConverter.ToUInt32(wav,12)!=0x20746d66 || BitConverter.ToUInt32(wav,16)!=16 ||
           BitConverter.ToUInt16(wav,20)!=1 || BitConverter.ToUInt16(wav,22)!=2 ||
           BitConverter.ToUInt32(wav,24)!=44100 || BitConverter.ToUInt16(wav,34)!=16 ||
           BitConverter.ToUInt32(wav,36)!=0x61746164 || BitConverter.ToUInt32(wav,40)!=wav.Length-44)
            throw new InvalidDataException();
        for(int i=44;i<wav.Length;i+=2){
            int sample=BitConverter.ToInt16(wav,i)*volume/100;
            wav[i]=(byte)sample;
            wav[i+1]=(byte)(sample>>8);
        }
        return wav;
    }

    readonly object gate=new object();
    int generation;
    internal int Cancel(){return Interlocked.Increment(ref generation);}
    internal void Play(int ticket,string file,int volume,string output){
        lock(gate){
            if(ticket!=Volatile.Read(ref generation)||volume==0)return;
            var wav=Samples(file,volume);
            var fmt=new Format{pcm=1,channels=2,rate=44100,bytes=176400,align=4,bits=16};
            int size=Marshal.SizeOf(typeof(Header));
            int offset=Marshal.OffsetOf(typeof(Header),"flags").ToInt32();
            IntPtr handle,buffer=IntPtr.Zero;
            var pinned=new GCHandle();
            bool prepared=false;
            if(waveOutOpen(out handle,FindOutput(output),ref fmt,IntPtr.Zero,IntPtr.Zero,0)!=0)
                throw new IOException("Audio output unavailable");
            try{
                if(ticket!=Volatile.Read(ref generation))return;
                pinned=GCHandle.Alloc(wav,GCHandleType.Pinned);
                buffer=Marshal.AllocHGlobal(size);
                var header=new Header{data=IntPtr.Add(pinned.AddrOfPinnedObject(),44),length=(uint)(wav.Length-44)};
                Marshal.StructureToPtr(header,buffer,false);
                if(waveOutPrepareHeader(handle,buffer,size)!=0)throw new IOException("Audio format");
                prepared=true;
                if(waveOutWrite(handle,buffer,size)!=0)throw new IOException("Audio playback");
                var timer=System.Diagnostics.Stopwatch.StartNew();
                while((Marshal.ReadInt32(buffer,offset)&Done)==0){
                    if(ticket!=Volatile.Read(ref generation))return;
                    if(timer.ElapsedMilliseconds>3000)throw new IOException("Audio timeout");
                    Thread.Sleep(16);
                }
            }finally{
                if(prepared){
                    waveOutReset(handle);
                    waveOutUnprepareHeader(handle,buffer,size);
                }
                waveOutClose(handle);
                if(buffer!=IntPtr.Zero)Marshal.FreeHGlobal(buffer);
                if(pinned.IsAllocated)pinned.Free();
            }
        }
    }
}
}
