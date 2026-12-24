// csc /r:System.Drawing.dll PackForest.cs, then run from the source folder.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
class PackForest {
  static void Main(){foreach(string name in new[]{"spruce","bough"})Pack("../scene/"+name);}
  static void Pack(string file) {
    using(var img=new Bitmap(file+".png"))
    using(var output=new BinaryWriter(File.Create(file+".rg8"))){
      int w=img.Width,h=img.Height;
      output.Write(w);output.Write(h);
      var data=img.LockBits(new Rectangle(0,0,w,h), ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
      try {
        byte[] src=new byte[w*4],dst=new byte[w*2];
        for(int y=h-1;y>=0;y--){
          Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),src,0,src.Length);
          for(int i=0;i<w;i++){
            int k=i*4;
            dst[2*i]=(byte)((295*src[k+2]+550*src[k+1]+155*src[k]+500)/1000);
            dst[2*i+1]=src[k+3];
          }
          output.Write(dst);
        }
      } finally {img.UnlockBits(data);}
    }
  }
}
