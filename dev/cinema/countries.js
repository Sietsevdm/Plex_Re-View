// Rebuild the static chapter map with "node dev/cinema/countries.js downloaded.geojson".
// Input: https://github.com/nvkelso/natural-earth-vector/blob/v5.1.1/geojson/ne_110m_admin_0_countries.geojson
import {readFileSync,writeFileSync} from 'node:fs';

const countries={};
const {features}=JSON.parse(readFileSync(process.argv[2],'utf8'));
// Plate carrée, cropped south of Cape Horn. Round shared edges identically.
const project=([lon,lat])=>[Math.round((180+lon)*3),Math.round((85-lat)*3)].join(',');
for(const {properties:p,geometry:g} of features){
  if(p.ISO_A2==='AQ') continue;
  const code=p.ISO_A2_EH==='-99' ? p.ADM0_A3 : p.ISO_A2_EH;
  const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  countries[code]=(countries[code]||'')+polygons.flatMap(rings=>rings.map(ring=>{
    const points=ring.map(project).filter((point,i,all)=>!i||all[i-1]!==point);
    return points.length<4?'':'M'+points.slice(0,-1).join(' ')+'Z';
  })).join('');
}
writeFileSync(new URL('../../public/countries.js',import.meta.url),
  '// Natural Earth 5.1.1, 1:110m. Public domain. Rebuild with dev/cinema/countries.js.\nwindow.ReViewCountries='+JSON.stringify(countries,null,2)+';\n');
