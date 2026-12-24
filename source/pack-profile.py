"""Build the offline profile fallback from OpenCV's 20x20 profile cascade.
Uses only the local cv2 distribution at build time. No image processing.
"""
from pathlib import Path
import cv2, struct
import xml.etree.ElementTree as ET

root=Path(__file__).resolve().parents[1]
xml=(Path(cv2.data.haarcascades)/'haarcascade_profileface.xml').read_text(encoding='utf-8')
(root/'licenses'/'OpenCV-profile.txt').write_text(xml.split('<!--')[1].split('-->')[0].strip()+'\n', encoding='utf-8')
c=ET.fromstring(xml).find('cascade')
assert c.findtext('width')=='20' and c.findtext('height')=='20'
features=c.find('features')
with (root/'scene'/'lib'/'profile.bin').open('wb') as out:
    for stage in c.find('stages'):
        tests=stage.find('weakClassifiers')
        out.write(struct.pack('<ff',len(tests),float(stage.findtext('stageThreshold'))))
        for t in tests:
            a,b,f,threshold=t.findtext('internalNodes').split()
            assert a=='0' and b=='-1'
            rects=features[int(f)].find('rects')
            assert 2<=len(rects)<=3
            out.write(struct.pack('<fff',float(threshold),*map(float,t.findtext('leafValues').split())))
            for j in range(3):
                x,y,w,h,wt=map(float,rects[j].text.split() if j<len(rects) else '0 0 0 0 0'.split())
                assert x+w<=20 and y+h<=20
                out.write(struct.pack('BBBBbxxx',int(x),int(y),int(w),int(h),int(wt)))
