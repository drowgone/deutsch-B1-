"""Render Milo's original pixel-art rig, contact poses and transparent animation strips."""
from PIL import Image, ImageDraw
from math import sin, cos, pi
from pathlib import Path
import json
out=Path(__file__).resolve().parents[1]/'assets/avatar/milo'
out.mkdir(parents=True,exist_ok=True)
ink='#202538'; shade='#303a52'; jacket='#465770'; light='#697e94'; boot='#674535'; sole='#b57e51'
skin='#efab79'; glow='#ffd59b'; hair='#683c32'; lock='#a65c39'; gold='#ffbd48'; amber='#de8130'
counts=dict(idle=4,walk=9,run=8,jump=5,climb=16,roll=5,flip=18,fall=14,land=18,wetland=18,hurt=6,angry=5,emote=4,point=4,wade=8,slip=5,hit=4,splash=5,tap=4,turn=5,shake=6,kick=6,gather=6)
def sprite(act,i,n,left):
    t=i/max(1,n-1); w=2*pi*i/n; s=sin(w); c=cos(w); swing=sin(t*pi)
    im=Image.new('RGBA',(64,64));d=ImageDraw.Draw(im)
    def poly(pts,col):d.polygon(pts,fill=col)
    def rect(x,y,X,Y,col):d.rectangle((x,y,X,Y),fill=col)
    def limb(points,width,color):
        p=[(round(x),round(y)) for x,y in points]
        d.line(p,fill=ink,width=width+2,joint='curve');d.line(p,fill=color,width=width,joint='curve')
    if act=='wetland':
        frame=sprite('land',i,n,left)
        pixels=frame.load()
        for y in range(64):
            for x in range(64):
                if pixels[x,y][:3]==(181,126,81): pixels[x,y]=(224,75,48,255)
                elif pixels[x,y][:3]==(103,69,53): pixels[x,y]=(145,40,29,255)
        return frame
    if act in ('flip','fall','land'):
        # Shoulder, hip, near knee/heel, elbow/palm, far knee/heel,
        # far palm, and head pitch. Specify contacts rather than rotating a standing sprite.
        stand=(31,30,30,42,35,49,36,58,40,35,43,40,26,49,25,58,24,39,0)
        brace=(34,33,28,44,40,48,38,58,42,33,47,32,28,52,23,58,22,36,8)
        if act=='flip':
            compact=(33,32,26,40,39,31,31,39,43,32,37,34,32,30,24,38,31,32,29)
            keys=[(0,brace),(.16,(31,27,29,40,33,47,30,55,34,19,38,12,24,44,18,49,20,17,-10)),
                  (.37,compact),(.65,compact),(.85,(32,28,27,40,40,43,38,53,40,25,47,21,24,46,19,52,19,25,4)),(1,brace)]
        elif act=='fall':
            keys=[(0,(34,30,29,42,39,48,41,56,40,27,45,24,24,47,19,51,18,34,9)),
                  (.27,(31,30,27,41,39,44,42,53,40,24,39,14,22,44,15,40,15,20,-8)),
                  (.63,(32,29,29,42,38,47,34,55,45,24,47,17,23,47,16,48,13,24,-6)),
                  (1,(33,30,29,42,38,48,38,58,42,29,47,28,26,49,23,57,18,31,5))]
        else:
            seated=(28,41,23,53,37,49,45,58,35,50,39,58,22,55,17,58,14,57,18)
            kneel=(34,34,27,47,41,46,40,58,43,45,43,57,22,56,16,57,29,47,21)
            keys=[(0,(33,30,29,42,38,48,38,58,42,29,47,28,26,49,23,57,18,31,5)),
                  (.12,seated),(.34,seated),(.55,kneel),(.72,(34,32,29,43,40,46,40,58,40,41,39,47,23,52,19,58,25,46,13)),
                  (.92,stand),(1,stand)]
        a,b=next((a,b) for a,b in zip(keys,keys[1:]) if t<=b[0])
        u=(t-a[0])/(b[0]-a[0]);u=u*u*(3-2*u)
        sx,sy,hx,hy,kx,ky,fx,fy,ex,ey,px,py,bkx,bky,bfx,bfy,bpx,bpy,pitch=[round(v+(q-v)*u) for v,q in zip(a[1],b[1])]
        def leg(kx,ky,fx,fy,col):
            limb([(hx,hy),(kx,ky),(fx,fy-1)],5,col)
            rect(fx-3,fy-2,fx+4,fy+2,ink);rect(fx-2,fy-2,fx+3,fy,boot);rect(fx-2,fy+1,fx+4,fy+1,sole)
        leg(bkx,bky,bfx,bfy,shade)
        limb([(sx-3,sy),(bpx-3,(sy+bpy)//2),(bpx,bpy)],4,shade);rect(bpx-2,bpy-1,bpx+1,bpy+2,skin)
        poly([(sx-6,sy-3),(sx+5,sy-2),(hx+6,hy+2),(hx-6,hy+2)],ink)
        poly([(sx-5,sy-2),(sx+3,sy-1),(hx+4,hy),(hx-5,hy)],jacket)
        leg(kx,ky,fx,fy,light)
        rect(hx-8,hy-4,hx-2,hy+3,ink);rect(hx-7,hy-3,hx-3,hy+1,'#21806e')
        # Reuse Milo's actual head and scarf; tilt at the neck, not the feet.
        face=sprite('idle',0,4,False).crop((13,5,46,32))
        face=face.rotate(-pitch,Image.Resampling.NEAREST,expand=True)
        im.alpha_composite(face,(sx-face.width//2,sy-face.height+2))
        limb([(sx,sy),(ex,ey),(px,py)],4,light);rect(px-2,py-1,px+2,py+2,skin);rect(px,py-1,px+2,py,glow)
        return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if left else im
    if act=='climb':
        # Fixed contact plane at x=44. During stance a planted hand moves
        # down 12 sprite pixels while the world moves the torso up by 12.
        phase=i/n
        bob=round(cos(4*pi*phase))
        def contact(ph,hi):
            u=(ph%1)*2
            if u<1:return 44,round(hi+12*u),0
            a=u-1
            return 44-round(5*sin(pi*a)),round(hi+12*(1-a)),sin(pi*a)
        def arm(ph,far):
            x,y,reach=contact(ph,14)
            elbow=(32-round(3*reach),y+7)
            limb([(30,30+bob),elbow,(x-2,y+1)],4,shade if far else light)
            rect(x-3,y-1,x,y+2,skin if far else glow)
        def leg(ph,far):
            x,y,reach=contact(ph,44)
            limb([(29,39+bob),(36+round(4*reach),y-8),(x-5,y-1)],5,shade if far else jacket)
            rect(x-6,y-3,x-1,y+1,boot);rect(x-5,y+1,x,y+2,sole)
        arm(phase+.5,True);leg(phase,True)
        poly([(25,27+bob),(35,27+bob),(32,42+bob),(22,42+bob),(23,32+bob)],ink)
        poly([(26,29+bob),(33,29+bob),(30,39+bob),(24,40+bob)],jacket)
        leg(phase+.5,False)
        # Single visible eye, projecting nose and swept fringe read as profile.
        def shape(pts,col):poly([(a,b+bob) for a,b in pts],col)
        shape([(22,14),(24,10),(29,9),(27,6),(35,8),(39,12),(39,19),(42,21),(39,23),(38,27),(27,28),(22,23)],ink)
        shape([(24,17),(37,15),(38,20),(41,21),(38,22),(37,26),(29,27),(25,23)],skin)
        shape([(32,17),(37,17),(37,20),(40,21),(37,22),(36,25),(32,25)],glow)
        shape([(21,18),(23,12),(27,10),(30,10),(29,7),(35,10),(39,13),(38,16),(34,15),(32,19),(29,18),(26,23),(23,22)],hair)
        shape([(24,14),(29,11),(35,12),(30,13),(26,16)],lock)
        rect(36,18+bob,37,20+bob,ink)
        tail=round(2*sin(4*pi*phase))
        shape([(24,26),(31,27),(36,26),(34,30),(26,31),(21,29),(14,32+tail),(16,28+tail),(13,27+tail),(21,25)],amber)
        shape([(25,26),(30,28),(36,26),(34,29),(28,30)],gold)
        rect(20,36+bob,26,43+bob,ink);rect(21,37+bob,25,41+bob,'#21806e');rect(21,42+bob,25,42+bob,'#efd8aa')
        arm(phase,False)
        return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if left else im
    pace={'run':10,'walk':7,'wade':5,'climb':4}.get(act,0)
    crouch={'jump':[5,0,-1,0,5][i%5],'slip':4,'roll':9*swing,'flip':8*swing,'gather':10*swing,'hurt':13*t,'splash':10*swing,'kick':2*swing,'hit':3*swing}.get(act,0)
    y=round(crouch-abs(c)*1.6*(pace>0)+(act=='idle' and i==2))
    lean=round({'run':3,'fall':-3,'slip':-5*swing,'gather':4*swing,'kick':-3*swing,'hit':-2*swing,'shake':2*s}.get(act,0))
    for side in [-1,1]:
        foot=32+side*(5+pace*s); fy=55-max(0,side*c)*pace*.7
        if act in ('roll','flip','jump','fall'):fy-=swing*(9 if side==1 else 6);foot+=side*5*swing
        if act in ('slip','splash'):foot+=side*swing*6
        if act=='kick' and side==1:foot+=13*swing;fy-=12*swing
        knee=(32+side*4+pace*c*.45+crouch*.38,48+y*.30)
        limb([(32+side*3,40+y),knee,(foot,fy)],5,shade if side<0 else jacket)
        fx,fy=round(foot),round(fy);rect(fx-3,fy-2,fx+4,fy+2,ink);rect(fx-2,fy-2,fx+3,fy,boot);rect(fx-2,fy+1,fx+4,fy+1,sole)
        if act in ('wade','slip','splash'):
            rect(fx-2,fy,fx+3,fy+1,'#a42d22')
            rect(fx+1,fy-1,fx+3,fy,'#ed6342')
    x=lean
    poly([(24+x,29+y),(35+x,27+y),(40+x,30+y),(41,42+y),(37,45+y),(23,43+y)],ink)
    poly([(25+x,30+y),(36+x,29+y),(38+x,32+y),(38,42+y),(24,41+y)],jacket)
    poly([(33+x,30+y),(37+x,30+y),(35,38+y),(33,37+y)],'#f6dfb6')
    rect(25,41+y,37,42+y,boot)
    for side in [-1,1]:
        hx=32+x+side*9-side*pace*s*.8;hy=39+y+side*c*pace*.25
        if act=='climb':hx=32+side*6;hy=25+y+side*8*s
        if act in ('jump','slip','fall','splash','hit'):hx+=side*5*swing;hy-=12*swing
        if act in ('flip','roll'):hx-=side*3*swing;hy+=3*swing
        if act in ('point','tap','turn','shake','gather','kick','emote','angry'):
            if side==1 or act in ('shake','gather','angry'):
                hx+=side*(4+5*swing);hy+= {'point':-9,'tap':-7+5*swing,'turn':-4-8*swing,'shake':-4+3*s,'gather':3+4*swing,'angry':-5-4*swing,'kick':-8,'emote':-5-7*swing}[act]
        limb([(32+x+side*6,31+y),((hx+32+x+side*7)/2,35+y),(hx,hy)],4,shade if side<0 else light)
        hx,hy=round(hx),round(hy);rect(hx-2,hy-2,hx+2,hy+2,skin);rect(hx,hy-2,hx+2,hy,glow)
        if act in ('hit','splash') and side==1:
            rect(hx-2,hy,hx+1,hy+2,'#bd392a')
            rect(hx,hy,hx+1,hy,'#fa8256')
        if act=='point' and side==1:rect(hx,hy-2,hx+5,hy-1,glow)
    rect(21,38+y,28,45+y,ink);rect(22,38+y,27,43+y,'#21806e');rect(23,39+y,24,42+y,'#66bda0');rect(23,44+y,27,44+y,'#efd8aa')
    # Head silhouette and asymmetric fringe, drawn on a local pixel grid.
    def head(pts,color):poly([(a+x,b+y) for a,b in pts],color)
    head([(22,13),(25,9),(30,9),(29,6),(36,8),(40,11),(44,13),(44,18),(42,20),(43,24),(39,28),(29,29),(25,26),(22,26),(20,22)],ink)
    head([(24,17),(40,15),(41,19),(41,22),(43,23),(40,24),(39,26),(36,28),(30,27),(26,24),(23,24),(22,21)],skin)
    head([(30,18),(39,16),(41,21),(40,25),(36,26),(31,24)],glow)
    head([(21,20),(22,13),(26,10),(32,10),(31,7),(37,10),(40,11),(43,14),(42,17),(38,16),(35,19),(35,16),(30,20),(30,17),(26,22),(25,24),(24,20)],hair)
    head([(23,15),(26,11),(32,11),(31,13),(38,11),(39,13),(31,15),(28,17),(29,14)],lock)
    rect(35+x,20+y,36+x,22+y,ink);rect(40+x,19+y,41+x,21+y,ink)
    if act=='idle' and i==3:rect(35+x,21+y,36+x,22+y,glow)
    rect(36+x,25+y,38+x,25+y,hair)
    if act=='angry':d.line([(34+x,18+y),(37+x,20+y)],fill=ink,width=2)
    tail=round(2*s);head([(29,27),(24,27),(18,26+tail),(14,28+tail),(17,30+tail),(15,32+tail),(22,31),(26,30),(28,33),(37,32),(39,28)],amber)
    head([(26,27),(31,29),(39,27),(38,30),(31,32),(26,30)],gold)
    if act=='hurt':im=im.rotate(round(77*t),Image.Resampling.NEAREST,center=(32,44)); box=im.getbbox();im=im.transform(im.size,Image.Transform.AFFINE,(1,0,0,0,1,box[3]-58),Image.Resampling.NEAREST)
    return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if left else im
def outline(frame):
    # A rolled pose can touch the floor with any part of its silhouette.
    pixels = frame.getchannel('A')
    points = sorted({(x+dx,y+dy) for y in range(64) for x in range(64)
                     if pixels.getpixel((x,y)) for dx,dy in ((0,0),(1,0),(1,1),(0,1))})
    def chain(points):
        hull = []
        for x,y in points:
            while len(hull) >= 2:
                (a,b),(c,d) = hull[-2:]
                if (c-a)*(y-b) > (d-b)*(x-a): break
                hull.pop()
            hull.append((x,y))
        return hull
    return chain(points)[:-1]+chain(reversed(points))[:-1]

manifest={};gallery=[];contacts={};roll_outlines={}
for act,n in counts.items():
    dirs=('down',) if act in ('idle','angry','emote') else ('up',) if act=='hurt' else ('right','left')
    for direction in dirs:
        folder=out/act/direction;folder.mkdir(parents=True,exist_ok=True)
        frames=[sprite(act,i,n,direction=='left') for i in range(n)]
        key=act+':'+direction
        contacts[key]=[f.getbbox()[3] for f in frames]
        if act=='roll': roll_outlines[key]=[outline(f) for f in frames]
        strip=Image.new('RGBA',(n*64,64))
        for i,f in enumerate(frames): f.save(folder/f'{i+1}.png');strip.paste(f,(64*i,0))
        strip.save(folder/'strip.png')
        manifest[act+':'+direction]=[f'assets/avatar/milo/{act}/{direction}/{i+1}.png' for i in range(n)]
        if direction!='left':gallery.append((act,frames))
(out/'frames.js').write_text('const avatarFrames = '+json.dumps(manifest,indent=1)+';\n'
    +'const avatarSoles = '+json.dumps(contacts)+';\n'
    +'const avatarRollOutlines = '+json.dumps(roll_outlines)+';\n')
cards=[]
for j in range(24):
    card=Image.new('RGB',(7*110,((len(gallery)+6)//7)*95),'#f2efe7');d=ImageDraw.Draw(card)
    for a,(label,frames) in enumerate(gallery):
        x=(a%7)*110;y=(a//7)*95;f=frames[j%len(frames)]
        card.paste(f,(x+23,y+3),f);d.text((x+8,y+72),label,fill=ink)
    cards.append(card)
cards[0].save(out/'harakatlar.gif',save_all=True,append_images=cards[1:],duration=135,loop=0)
# Side-view loop, using the same contact offset and distance/frame as the app.
preview=[]
for i in range(16):
    tile=Image.new('RGB',(144,84),'#e7ecf2');g=ImageDraw.Draw(tile)
    g.rectangle((48,0,94,84),fill='#fffdf7',outline='#909aaa')
    for j in range(-1,5):
        yy=round(j*24+i*24/16)
        g.line((52,yy,90,yy),fill='#d3dae4')
    for x,side in [(4,'right'),(75,'left')]:
        f=Image.open(out/'climb'/side/f'{i+1}.png')
        tile.paste(f,(x,10),f)
    preview.append(tile.resize((432,252),Image.Resampling.NEAREST))
preview[0].save(out/'tirmashish.gif',save_all=True,append_images=preview[1:],duration=75,loop=0)
# Preview the in-game curves (rotation belongs to the jump, not the PNG strip).
motion=[]
for j in range(74):
    tile=Image.new('RGB',(240,146),'#e8eef2');g=ImageDraw.Draw(tile)
    g.rounded_rectangle((0,90,118,146),5,fill='#fafcfb',outline='#a5b5bd')
    g.rectangle((132,57,156,63),fill='#a5b5bd');g.rectangle((130,131,240,146),fill='#f9faf8',outline='#9aabb4')
    def pose(action,t):
        return Image.open(out/action/'right'/f'{round((counts[action]-1)*t)+1}.png').convert('RGBA')
    t=min(1,j/24);u=max(0,min(1,(t-.06)/.85))
    f=pose('flip',t).rotate(-360*u*u*(3-2*u),Image.Resampling.NEAREST,center=(32,35))
    tile.paste(f,(round(2+60*t),round(90-61-38*4*t*(1-t))),f)
    t=min(1,j/21)
    f=pose('fall',t) if j<=21 else pose('land',min(1,(j-21)/32))
    tile.paste(f,(round(122+44*t),round(57+74*t*t-61)),f)
    motion.append(tile.resize((480,292),Image.Resampling.NEAREST))
motion[0].save(out/'salto-va-qonish.gif',save_all=True,append_images=motion[1:],duration=35,loop=0)
