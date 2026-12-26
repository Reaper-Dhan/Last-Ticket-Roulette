"""Builds the eight travellers as skinned GLBs with MPFB (MakeHuman).
Usage: blender -b -P build.py -- <unpacked packs> <prepared textures> <out dir> [name ...] [--preview]"""
import bpy, bmesh, glob, math, os, sys
import numpy as np
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

args = sys.argv[sys.argv.index('--') + 1:]
PREVIEW = '--preview' in args
SRC, TEX, OUT, *ONLY = [a for a in args if a != '--preview']
TARGETS = os.path.join(os.path.dirname(sys.modules['bl_ext.user_default.mpfb'].__file__), 'data', 'targets')
SYS = 'makehuman_system_assets/'

def race(a, c, f): return {'asian': a, 'caucasian': c, 'african': f}

CAST = {
    'anselm': dict(
        macro=dict(gender=1.0, age=0.70, muscle=0.55, weight=0.86, proportions=0.35, height=0.56, cupsize=0.5, firmness=0.5, race=race(0, 1, 0)),
        targets={'nose/nose-width2-incr': .5, 'nose/nose-volume-incr': .5, 'nose/nose-hump-incr': .3, 'cheek/*-cheek-volume-incr': .4, 'head/head-fat-incr': .35, 'chin/chin-width-incr': .4, 'eyes/*-eye-bag-incr': .6, 'forehead/forehead-nubian-incr': .2},
        eyes='grey', brow=('eyebrow011', (.17, .14, .12)), hair=('short04', (.28, .25, .22)),
        wear=[('shirts01/clothes/toigo_fisherman_sweater', 'sweater', .95, None), (SYS + 'clothes/male_casualsuit04', None, .95, 'legs'), ('hats01/clothes/jujube_newsboy_cap', 'cap', .95, 'hat')]),
    'quill': dict(
        macro=dict(gender=1.0, age=0.82, muscle=0.35, weight=0.24, proportions=0.55, height=0.62, cupsize=0.5, firmness=0.5, race=race(.1, .9, 0)),
        targets={'nose/nose-scale-vert-incr': .5, 'nose/nose-hump-incr': .6, 'nose/nose-point-down': .4, 'cheek/*-cheek-bones-incr': .6, 'cheek/*-cheek-volume-decr': .7, 'chin/chin-prominent-incr': .4, 'head/head-rectangular': .5, 'eyes/*-eye-bag-incr': .5},
        eyes='ice', brow=('eyebrow006', (.32, .30, .28)), hair=('short02', (.42, .40, .38)),
        wear=[('suits01/clothes/toigo_male_suit_tie_and_jacket', 'quill_suit', .85, None), (SYS + 'clothes/fedora01', 'fedora', .9, 'hat')]),
    'tamsin': dict(
        macro=dict(gender=0.0, age=0.97, muscle=0.35, weight=0.58, proportions=0.4, height=0.36, cupsize=0.55, firmness=0.2, race=race(.15, .85, 0)),
        targets={'nose/nose-point-down': .35, 'nose/nose-width3-incr': .3, 'mouth/mouth-angles-up': .3, 'cheek/*-cheek-bones-incr': .4, 'eyes/*-eye-bag-incr': .5, 'chin/chin-prominent-incr': .25},
        eyes='blue', brow=('eyebrow009', (.45, .43, .42)), hair=('ponytail01', (.55, .53, .52)),
        wear=[('suits01/clothes/toigo_female_suit_2', 'tamsin_suit', .9, None), ('hats01/clothes/aethelraed_unraed_cloche_hat', 'cloche', .95, 'hat'), ('glasses01/clothes/spamrakuen_tbm_glasses_frames_01', (.05, .03, .025), .35, None)]),
    'ode': dict(
        macro=dict(gender=1.0, age=0.60, muscle=0.72, weight=0.47, proportions=0.7, height=0.66, cupsize=0.5, firmness=0.5, race=race(0, .1, .9)),
        targets={'chin/chin-width-incr': .4, 'chin/chin-prominent-incr': .3, 'cheek/*-cheek-bones-incr': .4, 'head/head-square': .4, 'eyes/*-eye-bag-incr': .3},
        eyes='brown', brow=('eyebrow004', (.03, .025, .02)), hair=None,
        wear=[('suits01/clothes/toigo_male_double-breasted_suit', 'ode_coat', .92, None), ('hats02/clothes/mrgreaterthan_m1_helmet', 'helmet', .75, 'hat')]),
    'vesper': dict(
        macro=dict(gender=0.0, age=0.60, muscle=0.5, weight=0.55, proportions=0.65, height=0.5, cupsize=0.5, firmness=0.6, race=race(0, .1, .9)),
        targets={'cheek/*-cheek-bones-incr': .5, 'chin/chin-prominent-incr': .2, 'eyes/*-eye-bag-incr': .2},
        eyes='brown', brow=('eyebrow009', (.03, .025, .02)), hair=('afro01', (.05, .042, .04)),
        wear=[('suits01/clothes/toigo_female_double-breasted_suit', 'vesper_suit', .88, None)]),
    'rao': dict(
        macro=dict(gender=1.0, age=0.66, muscle=0.4, weight=0.62, proportions=0.5, height=0.45, cupsize=0.5, firmness=0.5, race=race(.3, .55, .15)),
        targets={'nose/nose-hump-incr': .3, 'nose/nose-width2-incr': .3, 'eyes/*-eye-bag-incr': .5, 'cheek/*-cheek-volume-incr': .2},
        eyes='brown', brow=('eyebrow011', (.06, .05, .045)), hair=('short04', (.13, .12, .12)),
        wear=[('suits01/clothes/toigo_suit_with_jacket_and_bowtie', 'rao_suit', .92, None), ('glasses01/clothes/spamrakuen_tbm_glasses_frames_01', (.5, .36, .14), .3, None)]),
    'ilse': dict(
        macro=dict(gender=0.0, age=0.52, muscle=0.45, weight=0.42, proportions=0.6, height=0.55, cupsize=0.45, firmness=0.6, race=race(0, 1, 0)),
        targets={'nose/nose-point-up': .3, 'chin/chin-prominent-incr': .3, 'cheek/*-cheek-bones-incr': .4},
        eyes='green', brow=('eyebrow010', (.30, .13, .06)), hair=('braid01', (.42, .15, .06)),
        wear=[('suits01/clothes/toigo_female_suit', 'ilse_suit', .9, None)]),
    'pell': dict(
        macro=dict(gender=1.0, age=0.52, muscle=0.45, weight=0.36, proportions=0.6, height=0.5, cupsize=0.5, firmness=0.5, race=race(1, 0, 0)),
        targets={'cheek/*-cheek-bones-incr': .3, 'chin/chin-width-decr': .2},
        eyes='brown', brow=('eyebrow006', (.03, .025, .02)), hair=('short01', (.045, .04, .04)),
        wear=[('suits01/clothes/toigo_suit_with_dinner_jacket', 'pell_jacket', .85, None)]),
    # the Conductor has no face: the game sets a signal lamp on these shoulders
    'conductor': dict(
        macro=dict(gender=1.0, age=0.55, muscle=0.78, weight=0.55, proportions=0.75, height=0.86, cupsize=0.5, firmness=0.5, race=race(0, 1, 0)),
        targets={}, eyes=None, brow=None, hair=None, skin='anselm',
        wear=[('suits01/clothes/toigo_male_double-breasted_suit', 'conductor_coat', .85, None), ('gloves01/clothes/toigo_gloves_short', 'gloves', .8, None)]),
}

# Faces the game blends between, as sums of MakeHuman's expression units.
FACES = {
    'blink': {'eye-left-closure': 1, 'eye-right-closure': 1},
    'wince': {'eye-left-closure': .55, 'eye-right-closure': .7, 'eyebrows-left-down': 1, 'eyebrows-right-down': 1, 'nose-left-elevation': .7, 'nose-right-elevation': .7, 'mouth-retraction': .8, 'mouth-parling': .5},
    'fear': {'eye-left-opened-up': .9, 'eye-right-opened-up': .9, 'eyebrows-left-inner-up': 1, 'eyebrows-right-inner-up': 1, 'mouth-open': .25, 'mouth-depression': .4},
    'smile': {'mouth-corner-puller': .8, 'eye-left-slit': .35, 'eye-right-slit': .35},
    'stern': {'eyebrows-left-down': .9, 'eyebrows-right-down': .9, 'eye-left-slit': .4, 'eye-right-slit': .4, 'mouth-compression': .6},
}

def image(path, data=False):
    im = bpy.data.images.load(path, check_existing=True)
    if data: im.colorspace_settings.name = 'Non-Color'
    return im

def material(name, diffuse=None, normal=None, rough=.8, colour=None, tint=None, alpha=None, bump=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = 0
    if colour: b.inputs['Base Color'].default_value = (*colour, 1)
    if diffuse:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = diffuse if not isinstance(diffuse, str) else image(diffuse)
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if alpha:
            nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
            m.blend_method = 'CLIP' if alpha == 'clip' else 'BLEND'
            m.alpha_threshold = .4
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(normal, True)
        n = nt.nodes.new('ShaderNodeNormalMap')
        n.inputs['Strength'].default_value = bump
        nt.links.new(t.outputs['Color'], n.inputs['Color'])
        nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    m.use_backface_culling = False
    return m

def recolour(path, colour, name, size=512):
    """Strand detail of a hair texture, in another colour."""
    src = bpy.data.images.load(path)
    w, h = src.size
    px = np.empty(w * h * 4, np.float32); src.pixels.foreach_get(px); px = px.reshape(-1, 4)
    g = px[:, :3] @ np.array([.3, .59, .11], np.float32)
    ref = np.median(g[px[:, 3] > .5]) if (px[:, 3] > .5).any() else .3
    shade = np.clip(g / max(ref, .02), .3, 2.2)[:, None]
    px[:, :3] = np.clip(shade * np.array(colour, np.float32), 0, 1)
    out = bpy.data.images.new(name, w, h, alpha=True)
    out.pixels.foreach_set(px.ravel())
    if w > size: out.scale(size, int(size * h / w))
    out.filepath_raw = os.path.join(TEX, name + '.png'); out.file_format = 'PNG'; out.save()
    return image(out.filepath_raw)

def one(pattern): return sorted(glob.glob(os.path.join(SRC, pattern)))[0]

def drop(obj, test):
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if test(v)], context='VERTS')
    bm.to_mesh(obj.data); bm.free()

def plain(obj):
    for m in list(obj.modifiers):
        if m.type != 'ARMATURE': obj.modifiers.remove(m)

def faces(body, kind):
    n = len(body.data.vertices)
    base = np.empty(n * 3, np.float32); body.data.vertices.foreach_get('co', base)
    sums = {}
    for face, units in FACES.items():
        d = np.zeros(n * 3, np.float32)
        for unit, w in units.items():
            k = TargetService.load_target(body, os.path.join(TARGETS, 'expression', 'units', kind, unit + '.target.gz'), weight=0, name='tmp')
            co = np.empty(n * 3, np.float32); k.data.foreach_get('co', co)
            d += (co - base) * w
            body.shape_key_remove(k)
        sums[face] = d
    if not body.data.shape_keys: body.shape_key_add(name='Basis')
    for face, d in sums.items():
        k = body.shape_key_add(name=face, from_mix=False)
        k.data.foreach_set('co', base + d); k.value = 0

def build(name, c):
    bpy.ops.wm.read_homefile(use_empty=True)
    body = HumanService.create_human(macro_detail_dict=c['macro'], feet_on_ground=True)
    for pat, w in c['targets'].items():
        found = glob.glob(os.path.join(TARGETS, pat + '.target.gz')) or [p for s in 'lr' for p in glob.glob(os.path.join(TARGETS, pat.replace('*', s) + '.target.gz'))]
        if not found: print('NO TARGET', pat)
        for f in found: TargetService.load_target(body, f, weight=w)
    TargetService.bake_targets(body)
    if c['eyes']: faces(body, 'african' if c['macro']['race']['african'] > .5 else 'caucasian')
    rig = HumanService.add_builtin_rig(body, 'game_engine')
    parts = []

    def add(path, kind): 
        o = HumanService.add_mhclo_asset(one(path + '/*.mhclo'), body, asset_type=kind, subdiv_levels=0, material_type='NONE')
        o.data.materials.clear()
        parts.append(o)
        return o

    eyes = brow = lash = None
    if c['eyes']:
        eyes = add(SYS + 'eyes/high-poly', 'Eyes')
        eyes.data.materials.append(material(name + '_eyes', one(SYS + f"eyes/materials/{c['eyes']}_eye.png"), rough=.12, alpha='blend'))
        brow = add(SYS + 'eyebrows/' + c['brow'][0], 'Eyebrows')
        brow.data.materials.append(material(name + '_brow', recolour(one(SYS + f"eyebrows/{c['brow'][0]}/*.png"), c['brow'][1], name + '_brow', 256), rough=.8, alpha='blend'))
        lash = add(SYS + 'eyelashes/eyelashes01', 'Eyelashes')
        lash.data.materials.append(material(name + '_lash', recolour(one(SYS + 'eyelashes/eyelashes01/*.png'), (.03, .025, .02), name + '_lash', 256), rough=.8, alpha='blend'))
    hair = None
    if c['hair']:
        hair = add(SYS + 'hair/' + c['hair'][0], 'Hair')
        hair.data.materials.append(material(name + '_hair', recolour(one(SYS + f"hair/{c['hair'][0]}/*diffuse.png"), c['hair'][1], name + '_hair', 1024), rough=.6, alpha='clip'))
    for path, look, rough, kind in c['wear']:
        o = add(path, 'Clothes')
        if isinstance(look, tuple): mat = material(name + '_frames', colour=look, rough=rough)
        elif look: mat = material(look, f'{TEX}/{look}.png', f'{TEX}/{look}_n.png', rough)
        else: mat = material(name + '_trousers', one(path + '/*diffuse.png'), one(path + '/*normal.png'), rough)
        o.data.materials.append(mat)
        if len(o.data.polygons) > 9000:   # modelled netting: far more than the game needs
            bpy.context.view_layer.objects.active = o
            m = o.modifiers.new('thin', 'DECIMATE'); m.ratio = 9000 / len(o.data.polygons)
            while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier='thin')
            bpy.ops.object.modifier_apply(modifier='thin')
        if kind == 'legs':   # trousers only: the sweater covers the rest
            hip = rig.data.bones['spine_01'].head_local.z
            drop(o, lambda v: v.co.z > hip + .06)
        if kind == 'hat' and hair:
            zs = sorted(v.co.z for v in o.data.vertices); brim = zs[int(len(zs) * .12)]
            top = max(v.co.z for v in hair.data.vertices)
            drop(hair, lambda v: v.co.z > brim + .012)
            print(name, 'hair cut at', round(brim, 3), 'was', round(top, 3))

    # drop helper geometry and the skin that clothes hide
    groups = {g.index: g.name for g in body.vertex_groups}
    hidden, keep = set(), set()
    for v in body.data.vertices:
        for g in v.groups:
            n = groups[g.group]
            if n == 'body' and g.weight > 0: keep.add(v.index)
            if n.startswith('Delete.') and g.weight > 0: hidden.add(v.index)
    hip = rig.data.bones['pelvis'].head_local.z
    neck = rig.data.bones['neck_01'].head_local.z if not c['eyes'] else 99
    drop(body, lambda v: v.index not in keep or v.index in hidden or v.co.z < hip - .1 or v.co.z > neck - .02)
    body.data.materials.clear()
    body.data.materials.append(material(name + '_skin', f"{TEX}/{c.get('skin', name)}.png", f"{TEX}/{c.get('skin', name)}_n.png", .56, bump=.8))
    bones = {b.name for b in rig.data.bones}
    for o in [body, *parts]:
        plain(o)
        for g in [g for g in o.vertex_groups if g.name not in bones]: o.vertex_groups.remove(g)
        while o.data.attributes.get('mask'): o.data.attributes.remove(o.data.attributes['mask'])
        for p in o.data.polygons: p.use_smooth = True; p.material_index = 0
        if o.data.shape_keys and o is not body: o.shape_key_clear()
        if o.parent is not rig: o.parent = rig
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            o.modifiers.new('rig', 'ARMATURE').object = rig
    for o, n in [(body, 'skin'), (eyes, 'eyes'), (brow, 'brow'), (lash, 'lash')]:
        if o: o.name = n
    if hair: hair.name = 'hair'
    rig.name = name
    print(name, 'height', round(max((o.matrix_world @ v.co).z for o in [body, *parts] for v in o.data.vertices), 3), {o.name: len(o.data.polygons) for o in [body, *parts]})

    if PREVIEW: preview(name)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [rig, body, *parts]: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', use_selection=True, export_animations=False, export_skins=True,
                              export_image_format='WEBP', export_image_quality=76, export_yup=True, export_apply=False, export_morph=True, export_morph_normal=False, export_def_bones=False)

def preview(name):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 12; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 520, 640
    top = max((o.matrix_world @ v.co).z for o in sc.objects if o.type == 'MESH' for v in o.data.vertices)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05, .06, .09, 1)
    def lamp(loc, power, size, col):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = power; l.size = size; l.color = col
        o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = loc
        d = bpy.data.objects.new('t', None); sc.collection.objects.link(d); d.location = (0, 0, top - .3)
        k = o.constraints.new('TRACK_TO'); k.target = d; k.track_axis = 'TRACK_NEGATIVE_Z'; k.up_axis = 'UP_Y'
    lamp((-1, -1.4, top + .7), 45, .5, (1, .85, .65)); lamp((1.6, .6, top), 30, .6, (.5, .65, 1))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (.45, -1.5, top - .2); cam.data.lens = 62
    d = bpy.data.objects.new('t', None); sc.collection.objects.link(d); d.location = (0, 0, top - .29)
    k = cam.constraints.new('TRACK_TO'); k.target = d; k.track_axis = 'TRACK_NEGATIVE_Z'; k.up_axis = 'UP_Y'
    sc.render.filepath = f'{TEX}/preview_{name}.png'
    bpy.ops.render.render(write_still=True)

for n in (ONLY or CAST): build(n, CAST[n])
