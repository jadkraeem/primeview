import re,sys,json
# بيولّد js/icons.js (جدول P + E). شغّله من جذر المستودع بعد: npm pack lucide-static وفكّه، ومرّر مجلد icons:
#   python tools/make-icons.py <path-to>/package/icons/
# بعدها رجّع كود التشغيل (ic/startIcons) لآخر الملف إذا انمسح.
SRC=sys.argv[1].rstrip('/')+'/'
# إيموجي ← اسم أيقونة Lucide
MAP=[
 ('👨‍🍳','chef-hat'),('🧾','receipt'),('💰','wallet'),('📊','chart-column'),('📦','package'),('🎟️','ticket'),('🎟','ticket'),
 ('🍔','utensils-crossed'),('📶','nfc'),('👥','users'),('🧰','layout-grid'),('☀️','sun'),('☀','sun'),('🌙','moon'),('🔒','lock'),
 ('⚙️','settings'),('⚙','settings'),('🍽️','utensils'),('🍽','utensils'),('🥡','shopping-bag'),('🔕','bell-off'),('🔔','bell'),
 ('💵','banknote'),('💳','credit-card'),('📲','smartphone'),('📱','smartphone'),('💬','message-circle'),('⏸️','circle-pause'),('⏸','circle-pause'),
 ('✅','circle-check'),('📝','notebook-pen'),('📞','phone'),('💾','save'),('🖨️','printer'),('🖨','printer'),('🟢','circle-dot'),
 ('⚠️','triangle-alert'),('⚠','triangle-alert'),('🪑','armchair'),('🛍️','shopping-bag'),('🛍','shopping-bag'),('📅','calendar'),
 ('✏️','pencil'),('✏','pencil'),('✎','pencil'),('📋','clipboard-list'),('🔄','history'),('🛒','shopping-cart'),('🗑️','trash-2'),('🗑','trash-2'),
 ('🗂️','folder-open'),('🗂','folder-open'),('📷','camera'),('⛔','ban'),('🎁','gift'),('🔍','search'),('🔀','shuffle'),('✍️','pen-line'),('✍','pen-line'),
 ('☕','coffee'),('👋','hand'),('⬆️','share'),('⬆','upload'),('🔑','key-round'),('📥','inbox'),('✨','sparkles'),('🔢','hash'),('⬇️','download'),('⬇','download'),('📏','ruler'),('👁️','eye'),('👁','eye'),('🎫','ticket'),('⏳','hourglass'),('⌛','hourglass'),('📨','send'),('🕵️','scroll-text'),('🕵','scroll-text'),
 ('🧩','puzzle'),('🎬','clapperboard'),('➕','plus'),('🏆','trophy'),('🪜','list-ordered'),('🌐','globe'),('🎨','palette'),
 ('⚡','zap'),('⭐','star'),('🤖','bot'),('🧮','calculator'),('🧪','flask-conical'),('👌','thumbs-up'),('▦','qr-code'),('🍳','chef-hat'),
 ('🏠','house'),('📤','share-2'),('✋','hand'),('💼','briefcase-business'),('🔥','flame'),('🛎️','bell-ring'),('🛎','bell-ring'),('⌫','delete'),('⎋','log-out'),('📢','megaphone'),('🏷️','tag'),('🏷','tag'),('🎉','party-popper'),('🛜','wifi'),('🏬','store'),
]
paths={}
for e,n in MAP:
    if n in paths: continue
    s=open(SRC+n+'.svg',encoding='utf-8').read()
    inner=re.search(r'<svg[^>]*>(.*)</svg>',s,re.S).group(1)
    paths[n]=re.sub(r'\s*\n\s*','',inner).replace(' />','/>')
out=['// =========================================================',
'// أيقونات خطّية بدل الإيموجي (من Lucide — ISC License، Copyright (c) Lucide Icons and Contributors)',
'// كل إيموجي معروف بأي نص بالصفحة بيتحوّل لأيقونة SVG بلون النص (currentColor)، فبتاخد لون المقهى لحالها،',
'// وبتطلع نفس الشكل على كل الأجهزة. بيشتغل على أي محتوى بينضاف بعدين (نوافذ، تنبيهات، أجوبة المساعد).',
'// للاستعمال المباشر: ic(\'name\').',
'// =========================================================',
'const P = {']
for n,p in paths.items(): out.append(f"  '{n}': '{p}',")
out.append('};')
out.append('/** إيموجي ← أيقونة (الأطول أولاً حتى 👨‍🍳 يسبق 🍳) */')
out.append('const E = {')
for e,n in MAP: out.append(f"  '{e}': '{n}',")
out.append('};')
open('js/icons.js','w',encoding='utf-8').write('\n'.join(out)+'\n')
print(len(paths),'icons')
