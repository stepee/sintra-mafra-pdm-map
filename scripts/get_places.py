"""Download the Overture Maps area extract. Usage: get_places.py theme type columns (see README)."""
import os,sys,time,pyarrow.dataset as ds,pyarrow.fs as fs,pyarrow.compute as pc,pyarrow.parquet as pq
os.makedirs('ov',exist_ok=True)
theme,typ,cols=sys.argv[1],sys.argv[2],sys.argv[3].split(',')
s=fs.S3FileSystem(anonymous=True,region='us-west-2')
t=time.time();d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={typ}/',filesystem=s,format='parquet')
print(typ,len(d.files),round(time.time()-t),flush=True)
b=lambda k:pc.field('bbox',k)
f=(b('xmin')<-9.17)&(b('xmax')>-9.51)&(b('ymin')<39.07)&(b('ymax')>38.72)
o=d.to_table(columns=cols,filter=f);pq.write_table(o,f'ov/{typ}.parquet');print(typ,o.num_rows,round(time.time()-t),o.schema.names,flush=True)
