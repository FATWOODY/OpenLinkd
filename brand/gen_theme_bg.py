# OPENLINKD menu background: original generative artwork (topographic contours + link network).
# Written for this project; no third-party artwork. Output is CC0 / part of the fork's own assets.
import numpy as np, sys
from scipy.ndimage import gaussian_filter, zoom
from PIL import Image, ImageDraw, ImageFilter
rng = np.random.default_rng(1201)
W, H, SS = 2500, 1382, 2
w, h = W*SS//2, H*SS//2  # field grid at (W,H) resolution when SS=2 -> compute at W,H

def field(shape, sigmas, weights):
    f = np.zeros(shape)
    for s, wt in zip(sigmas, weights):
        n = gaussian_filter(rng.standard_normal(shape), s, mode="wrap")
        f += wt * n / n.std()
    return f

# --- base gradient
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
nx, ny = xx / W, yy / H
base = np.zeros((H, W, 3), np.float32)
c0 = np.array([4, 18, 20]); c1 = np.array([10, 40, 42])
t = np.clip(ny*0.8 + (1-nx)*0.1, 0, 1)[..., None]
base[:] = c0*(1-t) + c1*t*0.9
glow = np.exp(-(((nx-0.5)/0.45)**2 + ((ny-0.18)/0.35)**2))[..., None]
base += glow * np.array([6, 55, 50])
gold = np.exp(-(((nx-0.92)/0.28)**2 + ((ny-1.0)/0.3)**2))[..., None]
base += gold * np.array([48, 34, 6])
img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert("RGBA")

# --- topographic contours from a smooth noise field
F = field((H, W), (140, 60, 22), (1.0, 0.45, 0.12))
F = (F - F.min()) / (F.max() - F.min())
N = 34
band = np.floor(F * N).astype(np.int32)
edge = np.zeros((H, W), bool)
edge[:, :-1] |= band[:, :-1] != band[:, 1:]
edge[:-1, :] |= band[:-1, :] != band[1:, :]
index = (band % 5 == 0)
fine = edge.astype(np.float32)
fine = gaussian_filter(fine, 0.7)
idxm = gaussian_filter((edge & index).astype(np.float32), 1.0)
# fade lines towards the vertical centre so UI stays readable
vig = (0.35 + 0.65*np.clip(np.abs(ny-0.5)*2.2, 0, 1))[..., None]
lay = np.zeros((H, W, 4), np.float32)
teal = np.array([46, 214, 176], np.float32)
lay[..., :3] = teal
lay[..., 3] = np.clip(fine*0.55 + idxm*1.1, 0, 1) * 0.42 * vig[..., 0] * 255
img = Image.alpha_composite(img, Image.fromarray(lay.astype(np.uint8), "RGBA"))

# --- link network (supersampled)
S = 2
net = Image.new("RGBA", (W*S, H*S), (0, 0, 0, 0))
d = ImageDraw.Draw(net)
pts = []
tries = 0
while len(pts) < 70 and tries < 20000:
    tries += 1
    p = (rng.uniform(0.02, 0.98)*W, rng.uniform(0.04, 0.96)*H)
    if all((p[0]-q[0])**2 + (p[1]-q[1])**2 > 190**2 for q in pts):
        pts.append(p)
pts = np.array(pts)
for i, p in enumerate(pts):
    dist = np.hypot(*(pts - p).T)
    for j in np.argsort(dist)[1:4]:
        if dist[j] < 420 and i < j or (dist[j] < 420 and i not in np.argsort(np.hypot(*(pts-pts[j]).T))[1:4]):
            a = (46, 214, 176, 70)
            d.line([(p[0]*S, p[1]*S), (pts[j][0]*S, pts[j][1]*S)], fill=a, width=2*S//2+1)
gold_idx = set(rng.choice(len(pts), 9, replace=False).tolist())
for i, p in enumerate(pts):
    x, y = p*S
    if i in gold_idx:
        r = 7*S
        d.ellipse((x-r, y-r, x+r, y+r), fill=(242, 182, 50, 235))
        r2 = 15*S
        d.ellipse((x-r2, y-r2, x+r2, y+r2), outline=(242, 182, 50, 110), width=S)
    else:
        r = 4*S
        d.ellipse((x-r, y-r, x+r, y+r), fill=(120, 240, 210, 200))
        r2 = 9*S
        d.ellipse((x-r2, y-r2, x+r2, y+r2), outline=(46, 214, 176, 70), width=S)
net = net.resize((W, H), Image.LANCZOS)
halo = net.filter(ImageFilter.GaussianBlur(10))
img = Image.alpha_composite(img, halo)
img = Image.alpha_composite(img, net)

# --- soft vignette
vg = np.clip(1 - 0.55*(((nx-0.5)/0.75)**2 + ((ny-0.5)/0.85)**2), 0.35, 1)[..., None]
out = np.asarray(img.convert("RGB")).astype(np.float32) * vg
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(sys.argv[1], "WEBP", quality=72, method=6)
print("ok")
