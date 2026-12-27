import assert from 'node:assert/strict';
import test from 'node:test';
import { readLibrary } from './library-readers.js';

const movie = { type:'movie', content_id:'m', title:'Example', tmdb_id:'42', year:2020, user_state:{played:true} };
const series = { type:'series', content_id:'series:ab', title:'Test series', imdb_id:'tt123' };
const seasons = row => row.media_type === 'movie' ? [0] : [1, 0];
const plexPage = (items, extra = {}) => ({ MediaContainer:{ Metadata:items, size:items.length, ...extra } });
const sections = { MediaContainer:{ Directory:[{type:'movie',key:'1'}, {type:'artist',key:'2'}, {type:'show',key:'3'}] } };

test('Plex pages through only video sections, matches series once and merges overlapping episode ranges', async () => {
  const calls = [];
  const show = { ratingKey:17, title:'Test series', year:2017, guid:'plex://show/test', Guid:[{id:'imdb://tt123'}] };
  const result = await readLibrary('plex', async path => {
    calls.push(path);
    if (path === '/library/sections') return sections;
    const url = new URL(path, 'https://test.invalid');
    const offset = Number(url.searchParams.get('X-Plex-Container-Start'));
    if (url.pathname === '/library/sections/1/all') {
      if (!offset) return plexPage([{ratingKey:'a', title:'Original', guid:'imdb://tt21', viewOffset:1000}], {totalSize:2});
      return plexPage([{ratingKey:'b', title:'New', viewCount:1, Guid:[{id:'tmdb://17'}], thumb:'private'}], {offset:1,totalSize:2});
    }
    if (url.pathname === '/library/sections/3/all') return plexPage([show, show, {ratingKey:99, title:'Other'}]);
    if (url.pathname === '/library/metadata/17/allLeaves') {
      if (!offset) return plexPage([{parentIndex:1,index:1, indexEnd:2},{parentIndex:3,index:1,viewCount:1}], {totalSize:4});
      return plexPage([{parentIndex:1,index:2,viewCount:1},{parentIndex:0,index:7,viewOffset:900}], {offset:2,totalSize:4});
    }
    throw new Error('unexpected path');
  }, row => row.grandparent_title === 'Other' ? [] : seasons(row));
  assert.equal(result.partial, false);
  assert.equal(calls.length, 6);
  assert.ok(calls.slice(1).every(path => path.includes('includeGuids=1')));
  const films = result.rows.filter(row => row.media_type === 'movie');
  assert.deepEqual(films.map(row => [row.title,row.guids,row.started,row.played]), [
    ['Original',['imdb://tt21'],true,false], ['New',['tmdb://17'],true,true],
  ]);
  const episodes = result.rows.filter(row => row.media_type === 'episode');
  assert.deepEqual(episodes.map(row => [row.parent_media_index,row.media_index,row.started,row.played]), [
    [1,1,false,false],[1,2,true,true],[0,7,true,false],
  ]);
  assert.deepEqual(episodes[0].grandparent_guids,['plex://show/test','imdb://tt123']);
  assert.ok(episodes.every(row => row.seasonComplete));
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('Silo reads only matching seasons, preserves watched and in-progress status and encodes cursors', async () => {
  const calls = [];
  const result = await readLibrary('silo', async path => {
    calls.push(path);
    switch (path) {
      case '/catalog?type=movie&limit=200':
        return { items:[movie], page:{has_more:true,next_cursor:'a&b'} };
      case '/catalog?type=movie&limit=200&cursor=a%26b':
        return { items:[{...movie,content_id:'m2',title:'Sequel',tmdb_id:'43',user_state:{played:false},position_seconds:3}] };
      case '/catalog?type=series&limit=200':
        return { items:[series,{...series,content_id:'skip',title:'Other'}], page:{has_more:true,next_cursor:'a&b'} };
      case '/catalog?type=series&limit=200&cursor=a%26b':
        return { items:[series] };
      case '/catalog/series/series%3Aab/seasons':
        return { items:[1,1,2,0].map(season_number => ({season_number})) };
      case '/catalog/series/series%3Aab/seasons/1/episodes':
        return { items:[
          {episode_number:1,episode_number_end:2,user_data:{played:true},poster_url:'secret'},
          {episode_number:3,user_data:{position_seconds:13,played:false}},
        ] };
      case '/catalog/series/series%3Aab/seasons/0/episodes':
        return { items:[{season_number:0,episode_number:4}] };
      default: throw new Error('unexpected path');
    }
  }, row => row.grandparent_title === 'Other' ? [] : seasons(row));
  assert.equal(result.partial,false);
  assert.equal(calls.length,7);
  assert.deepEqual(calls.slice(0,2),['/catalog?type=series&limit=200','/catalog?type=movie&limit=200']);
  const films = result.rows.filter(row => row.media_type === 'movie');
  assert.deepEqual(films.map(row => [row.title,row.guids,row.year,row.started,row.played]), [
    ['Example',['tmdb://42'],2020,true,true], ['Sequel',['tmdb://43'],2020,true,false],
  ]);
  const episodes = result.rows.filter(row => row.media_type === 'episode');
  assert.deepEqual(episodes[0].grandparent_guids,['imdb://tt123']);
  assert.ok(episodes.every(row => row.seasonComplete));
  assert.deepEqual(episodes.map(row => [row.parent_media_index,row.media_index,row.started,row.played]), [
    [1,1,true,true],[1,2,true,true],[1,3,true,false],[0,4,false,false],
  ]);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('Silo discovers episodes while the movie cursor is still advancing', async () => {
  let movies = 0, atEpisode;
  const result = await readLibrary('silo', async path => {
    if (path.startsWith('/catalog?type=movie')) {
      movies++;
      return {items:[{...movie,content_id:movies}],page:{has_more:movies < 50,next_cursor:String(movies)}};
    }
    if (path.startsWith('/catalog?type=series')) return {items:[series]};
    if (path.endsWith('/seasons')) return {items:[{season_number:1}]};
    atEpisode = movies;
    return {items:[{episode_number:1,user_data:{played:true}}]};
  }, seasons);
  assert.equal(result.partial,false);
  assert.equal(movies,50);
  assert.ok(atEpisode > 0 && atEpisode < movies);
});

test('Silo switches once to mixed pages for rejected or ignored scopes, never for denied access', async () => {
  for (const code of [400,422,0,403]) {
    const calls = [];
    const result = await readLibrary('silo', async path => {
      calls.push(path);
      if (path.startsWith('/catalog?type=video')) return {items:[movie]};
      if (!code) return {items:[movie]}; // server ignored the series filter
      throw Object.assign(new Error(),{code});
    }, seasons);
    assert.equal(result.partial,code === 403);
    assert.equal(result.rows.length,code === 403 ? 0 : 1);
    assert.equal(calls.filter(p => p.includes('type=video')).length,code === 403 ? 0 : 1);
  }
});

test('an incomplete Silo season does not invalidate a fully read season of the same show', async () => {
  const result = await readLibrary('silo', async path => {
    if (path.includes('type=movie')) throw new Error('library unavailable');
    if (path.includes('type=series')) return {items:[series]};
    if (path.endsWith('/seasons')) return {items:[1,2,3].map(season_number => ({season_number}))};
    const items = [{episode_number:1,user_data:{played:true}}];
    if (path.endsWith('/2/episodes')) items.push({episode_number:3,episode_number_end:2});
    return {items,page:{has_more:path.endsWith('/3/episodes')}};
  }, () => [1,2,3]);
  assert.equal(result.partial,true);
  assert.deepEqual(result.rows.map(row => [row.parent_media_index,!!row.seasonComplete]), [
    [1,true],[2,false],[3,false],
  ]);
});

test('partial Silo reads never turn missing flags into explicit unwatched titles or repeat cursors', async () => {
  let calls = 0;
  const result = await readLibrary('silo', async path => {
    calls++;
    if (path.startsWith('/catalog?type=series')) return {items:[series]};
    if (path.startsWith('/catalog?type=movie')) return {
      items:[movie,{...movie,content_id:'no-flag',user_state:undefined}],
      page:{has_more:true,next_cursor:'same'},
    };
    if (path.endsWith('/seasons')) return {items:[{season_number:1}]};
    throw new Error('private upstream details');
  }, seasons);
  assert.equal(calls,5);
  assert.equal(result.partial,true);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].played,true);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('only external Silo content identifiers become matching IDs, and unsafe path segments are rejected', async () => {
  const calls = [];
  const result = await readLibrary('silo', async path => {
    calls.push(path);
    if (path.startsWith('/catalog?type=series')) return {items:[{...series,content_id:'..'}]};
    return { items:[
      {...movie,tmdb_id:null,content_id:'movie-imdb-tt937'},
      {...movie,tmdb_id:null,content_id:937},
    ] };
  }, seasons);
  assert.equal(calls.length,2);
  assert.equal(result.partial,true);
  assert.deepEqual(result.rows.map(row => row.guids),[['imdb://tt937'], []]);
});

test('invalid or stalled Plex pages keep valid films and report partial results',async () => {
  const result = await readLibrary('plex', async path => {
    if (path === '/library/sections') return sections;
    if (path.startsWith('/library/sections/1/all')) {
      if (path.includes('Container-Start=0')) return plexPage([{ratingKey:6,title:'Example',viewCount:1}],{totalSize:4});
      return plexPage([],{totalSize:4});
    }
    return {MediaContainer:{}};
  }, seasons);
  assert.equal(result.partial,true);
  assert.equal(result.rows[0].title,'Example');
  assert.equal(result.rows.length,1);
});

test('only a fully read Plex series gets a complete flag, even when other shows fail', async () => {
  const result = await readLibrary('plex', async path => {
    if (path === '/library/sections') return {MediaContainer:{Directory:[{type:'show',key:1}]}};
    if (path.includes('/sections/')) return plexPage([1,2,3].map(ratingKey => ({ratingKey,title:'Show '+ratingKey})));
    const episode = {parentIndex:1,index:1,viewCount:1};
    if (path.includes('/metadata/2/')) return plexPage([episode,{parentIndex:1,index:null}]);
    if (path.includes('/metadata/3/')) {
      if (path.includes('Container-Start=1')) throw new Error('page unavailable');
      return plexPage([episode],{totalSize:2});
    }
    return plexPage([episode]);
  },seasons);
  assert.equal(result.partial,true);
  assert.deepEqual(result.rows.map(row => [row.grandparent_title,!!row.seasonComplete]), [
    ['Show 1',true],['Show 2',false],['Show 3',false],
  ]);
});

test('a Plex server ignoring pagination cannot turn repeated rows into a complete scan', async () => {
  let calls = 0;
  const result = await readLibrary('plex', async path => {
    calls++;
    if (path === '/library/sections') return {MediaContainer:{Directory:[{type:'movie',key:1}]}};
    return plexPage([{ratingKey:'7',title:'Example',viewCount:1}], {totalSize:500});
  },seasons);
  assert.equal(calls,3);
  assert.equal(result.partial,true);
  assert.equal(result.rows.length,1);
});

test('a provider scan uses bounded concurrency and respects cancellation', async () => {
  let active = 0, peak = 0, calls = 0;
  const get = async path => {
    calls++;
    if (path.startsWith('/catalog?type=movie')) return {items:[]};
    if (path.startsWith('/catalog?type=series')) return {items:Array.from({length:50},(_,i) => ({...series,content_id:i}))};
    active++;
    peak = Math.max(peak,active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return {items:[]};
  };
  assert.deepEqual(await readLibrary('silo',get,seasons),{rows:[],partial:false});
  assert.ok(peak > 1 && peak <= 6);
  assert.equal(calls,52);
  assert.deepEqual(await readLibrary('silo',get,seasons,AbortSignal.abort()),{rows:[],partial:true});
  assert.equal(calls,52);
});
