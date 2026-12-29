import bpy,struct,json,sys,os
import numpy as np
out=sys.argv[sys.argv.index('--')+1]; os.makedirs(out,exist_ok=True)
for o in bpy.data.objects:
    if o.type=='CURVE': print('CURVE',o.name,'res',o.data.resolution_u,'bevres',o.data.bevel_resolution,'depth',o.data.bevel_depth,'pts',sum(len(s.points)+len(s.bezier_points) for s in o.data.splines)); o.data.bevel_resolution=min(o.data.bevel_resolution,1 if o.name=='face' else 0)
rig=bpy.data.objects['RIG']; rig.rotation_euler=(0,0,0); rig.location=(0,0,0)
bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get()
skip=('foot','plus','collar','cross','screw','label','latch')
groups={};keys=[];shapes=[];inst=[]
for o in bpy.data.objects:
    if o.type not in('MESH','CURVE') or o.name.startswith(skip) or o.hide_render: continue
    e=o.evaluated_get(dg); me=e.to_mesh(); me.calc_loop_triangles()
    mat=(o.material_slots[0].material.name if o.material_slots and o.material_slots[0].material else 'none')
    n=len(me.loop_triangles)
    if not n: print('EMPTY',o.name); continue
    lt=np.zeros(n*3,np.int32); me.loop_triangles.foreach_get('loops',lt)
    lv=np.zeros(len(me.loops),np.int32); me.loops.foreach_get('vertex_index',lv)
    co=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3)
    cn=np.zeros(len(me.loops)*3,np.float32); me.corner_normals.foreach_get('vector',cn); cn=cn.reshape(-1,3)
    mw=np.array(o.matrix_world); co=co@mw[:3,:3].T+mw[:3,3]
    ki=-1
    if o.name.startswith('key '):
        ki=len(keys); _,x,y=o.name.split()[:3]; b=co.max(0)-co.min(0); keys.append([int(x),int(y),round(float(b[0]),3),round(float(b[1]),3),mat])
    if ki>=0:
        c0=np.array([(keys[ki][0]-431)*8.8/862,(920-keys[ki][1])*8.8/862,0],np.float32); rel=co[lv[lt]]-c0
        q=np.concatenate([np.round(rel/10*32767).astype(np.int32),np.round(cn[lt]*127).astype(np.int32)],1); u,inv=np.unique(q,axis=0,return_inverse=True); inv=inv.reshape(-1)
        hit=next((i for i,s in enumerate(shapes) if s[0].shape==u.shape and len(s[1])==len(inv) and np.abs(s[0]-u).max()<=2 and (s[1]==inv).mean()>.98),None)
        if hit is None: hit=len(shapes); shapes.append((u,inv))
        inst.append([hit,round(float(c0[0]),4),round(float(c0[1]),4),ki,mat]); e.to_mesh_clear(); continue
    groups.setdefault(mat,[]).append((co[lv[lt]],cn[lt],ki))
    e.to_mesh_clear()
blob=b'';meta={'keys':keys,'groups':[]}
for mat,ps in groups.items():
    p=np.concatenate([a for a,_,_ in ps]);nn=np.concatenate([b for _,b,_ in ps]);k=np.concatenate([np.full(len(a),c) for a,_,c in ps])
    q=np.round(p/10*32767).clip(-32767,32767).astype(np.int16); m=np.round(nn*127).clip(-127,127).astype(np.int8)
    v=np.concatenate([q.astype(np.int32),k[:,None].astype(np.int32),m.astype(np.int32)],1)
    u,inv=np.unique(v,axis=0,return_inverse=True); inv=inv.reshape(-1)
    vb=np.zeros(len(u),dtype=[('p','<i2',4),('n','i1',4)]); vb['p'][:,:4]=u[:,:4]; vb['n'][:,:3]=u[:,4:7]
    ib=inv.astype('<u4').tobytes(); vbb=vb.tobytes()
    meta['groups'].append({'mat':mat,'v':len(u),'i':len(inv),'vo':len(blob),'io':len(blob)+len(vbb)}); blob+=vbb+ib
    print('G',mat,len(u),len(inv)//3)
meta['shapes']=[]
for u,inv in shapes:
    vb=np.zeros(len(u),dtype=[('p','<i2',4),('n','i1',4)]); vb['p'][:,:3]=u[:,:3]; vb['p'][:,3]=-1; vb['n'][:,:3]=u[:,3:6]; vbb=vb.tobytes(); meta['shapes'].append({'v':len(u),'i':len(inv),'vo':len(blob),'io':len(blob)+len(vbb)}); blob+=vbb+inv.astype('<u4').tobytes()
meta['inst']=inst; print('SHAPES',len(shapes),'for',len(inst),'keys')
open(out+'/calc.bin','wb').write(blob); json.dump(meta,open(out+'/calc.json','w'))
print('BYTES',len(blob),'keys',len(keys))
for m in bpy.data.materials:
    b=m.node_tree.nodes.get('Principled BSDF')
    if b: print('P',m.name,{k:([round(c,4) for c in b.inputs[k].default_value] if hasattr(b.inputs[k].default_value,'__len__') else round(b.inputs[k].default_value,3)) for k in('Base Color','Roughness','Metallic','Coat Weight','Coat Roughness','IOR')},[l.to_socket.name for l in m.node_tree.links if l.to_node==b])
    for n in m.node_tree.nodes:
        if n.type=='MIX': print('   mix',[(round(i.default_value,3) if isinstance(i.default_value,float) else [round(c,3) for c in i.default_value]) for i in n.inputs if i.enabled and not i.is_linked and hasattr(i,'default_value')])
