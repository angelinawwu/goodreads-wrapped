import sys
from PIL import Image
a=Image.open(sys.argv[1]).convert('RGB'); b=Image.open(sys.argv[2]).convert('RGB').resize(a.size)
crop = [float(x) for x in sys.argv[4].split(',')] if len(sys.argv)>4 else None
if crop:
    W,H=a.size; box=(int(crop[0]*W),int(crop[1]*H),int(crop[2]*W),int(crop[3]*H)); a=a.crop(box); b=b.crop(box)
    s=max(1,int(900/ (a.size[0]*2))); a=a.resize((a.size[0]*s,a.size[1]*s)); b=b.resize((b.size[0]*s,b.size[1]*s))
o=Image.new('RGB',(a.size[0]*2+10,a.size[1]),'white'); o.paste(a,(0,0)); o.paste(b,(a.size[0]+10,0)); o.save(sys.argv[3])
