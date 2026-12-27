#!/bin/bash
# Regenerate every static page from the site's own data, then splice the
# homepage first screen back in. Run this after any menu change.
set -e
cd /workspace/seo
cp /workspace/vitwar/public/js/menu-data.js menu-data.mjs
cp /workspace/vitwar/public/js/zones.js zones.mjs
node build.mjs
cp -a out/. /workspace/vitwar/public/
node gen-first-screen.mjs
python3 - <<'PY'
import io
p='/workspace/vitwar/public/index.html'
s=io.open(p,encoding='utf-8').read()
start=s.index('<div id="menuBody">')+len('<div id="menuBody">')
tail='\n    </div>\n  </div>\n</section>'
end=s.index(tail,start)
block=io.open('/workspace/seo/menu-first-screen.html',encoding='utf-8').read()
io.open(p,'w',encoding='utf-8').write(s[:start]+'\n'+block.rstrip()+s[end:])
print('first screen spliced')
PY
