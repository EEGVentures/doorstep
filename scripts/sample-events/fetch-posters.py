"""Downloads the See Tickets posters named in scripts/sample-events/seetickets/*.txt into public/sample/st/ (600px)."""
import glob, hashlib, io, os, urllib.request
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public/sample/st')
for f in glob.glob(os.path.join(ROOT, 'scripts/sample-events/seetickets/*.txt')):
    for line in open(f, encoding='utf-8'):
        if not line.strip(): continue
        p = line.split('~')[9]
        dest = os.path.join(OUT, hashlib.md5(p.encode()).hexdigest()[:12] + '.jpg')
        if os.path.exists(dest): continue
        data = urllib.request.urlopen(urllib.request.Request('https://c.ststat.net/content/entimg/' + p.lstrip('/'), headers={'User-Agent': 'doorstep-staging'}), timeout=20).read()
        im = Image.open(io.BytesIO(data)).convert('RGB')
        im = im.resize((600, round(im.height * 600 / im.width)), Image.LANCZOS)
        im.save(dest, quality=84, optimize=True, progressive=True)
        print('saved', p)
