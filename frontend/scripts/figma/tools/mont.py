import sys
from PIL import Image, ImageDraw
# mont.py out.png id1 id2 ... : rows of (studio|figma) pairs, 3 pairs per row
out=sys.argv[1]; ids=sys.argv[2:]; W,H=216,384; per=3
rows=(len(ids)+per-1)//per
M=Image.new('RGB',(per*(2*W+16),rows*(H+18)),'white'); d=ImageDraw.Draw(M)
for i,k in enumerate(ids):
  x=(i%per)*(2*W+16); y=(i//per)*(H+18)
  for j,p in enumerate(('studio','figma')):
    try: M.paste(Image.open(f'shots/{p}-{k}.png').convert('RGB').resize((W,H)),(x+j*W,y+16))
    except Exception as e: d.text((x+j*W+4,y+40),'missing',fill='red')
  d.text((x+2,y+2),k,fill='black')
M.save(out); print(out)
