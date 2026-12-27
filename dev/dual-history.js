// Deterministic fixtures for dev/dual.js. These are upstream playback rows,
// so the real Silo adapter, profile linking and stats build every recap.
export const users = ['Sietse', 'Mila', 'Daan', 'Noor', 'Jesse', 'Fleur'].map((friendly_name, i) => ({
  user_id: i + 1, friendly_name, username: friendly_name.toLowerCase(), is_admin: i === 0 ? 1 : 0,
}));
export const accounts = ['Sietse V.', 'Mila', 'Daan K.', 'Noor', 'Alex'].map((profile_name, i) => ({
  user_id: i + 1, username: 'silo' + (i + 1), profiles: [{ profile_id: 'default', profile_name }],
}));

// Title, local poster filename, runtime in minutes and episodes by season.
const titles = [
  ['Dune: Part Two', 'dune', 165],
  ['Oppenheimer', 'oppenheimer', 180],
  ['Interstellar', 'interstellar', 169],
  ['The Matrix', 'matrix', 136],
  ['Arrival', 'arrival', 116],
  ['Paddington 2', 'paddington', 103],
  ['Inception', 'inception', 148],
  ['Hot Fuzz', 'hot-fuzz', 121],
  ['The Grand Budapest Hotel', 'budapest', 99],
  ['Spirited Away', 'spirited-away', 125],
  ['Parasite', 'parasite', 132],
  ['Top Gun: Maverick', 'maverick', 130],
  ['Jaws', 'jaws', 124],
  ['Gladiator', 'gladiator', 155],
  ['The Iron Giant', 'iron-giant', 86],
  ['Heat', 'heat', 170],
  ['Mad Max: Fury Road', 'fury-road', 120],
  ['Severance', 'severance', 52, [9, 10]],
  ['Andor', 'andor', 44, [12, 12]],
  ['Slow Horses', 'slow-horses', 43, [6, 6, 6, 6, 6]],
  ['The Last of Us', 'last-of-us', 50, [9, 7]],
  ['The Bear', 'bear', 31, [8, 10, 10, 10]],
  ['Shogun', 'shogun', 53, [10]],
  ['Succession', 'succession', 55, [10, 10, 9, 10]],
  ['Reacher', 'reacher', 47, [8, 8, 8]],
  ['Breaking Bad', 'breaking-bad', 45, [7, 13, 13, 13, 16]],
  ['The Office', 'the-office', 22, [6, 22, 25, 19, 28]],
  ['Ted Lasso', 'ted-lasso', 32, [10, 12, 12]],
  ['Stranger Things', 'stranger-things', 51, [8, 9, 8, 9]],
  ['Better Call Saul', 'better-call-saul', 46, [10, 10, 10, 10, 10, 13]],
  ['Taskmaster', 'taskmaster', 43, [6, 5, 5, 8, 8, 10]],
  ['Dark', 'dark', 50, [10, 8, 8]],
];
export const library = titles.map(([title, poster, minutes, seasons], i) => ({
  title, poster, minutes, seasons, rating_key: String(i + 1), media_type: seasons ? 'show' : 'movie',
}));
const films = library.filter(t => !t.seasons);
const series = library.filter(t => t.seasons);
let seed = 9106;
const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
const pick = items => items[Math.floor(random() * items.length)];
function shuffle(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const plex = [], silo = [];
export const currentYear = new Date().getUTCFullYear();
// Preserve the two original seasons of fixtures, then fill the other
// selectable years so any pair has viewing history in the live demo.
for (const year of [currentYear - 1, currentYear, currentYear - 2, currentYear - 3, currentYear - 4]) {
  const current = year === currentYear;
  const age = currentYear - year;
  const targets = current ? [168, 193, 127, 142, 149, 108, 92, 43, 64, 135, 97]
    : [146, 124, 111, 88, 154, 70, 42, 45, 52, 54, 76];
  const seen = new Map();
  [...users, ...accounts].forEach((person, index) => {
    const { user_id, profiles } = person;
    const favorite = age > 1 ? films[[1,4,3][age-2]] :
      films[(current ? [0, 1, 2, 2, 1, 0, 1, 0, 1, 0, 2] : [2, 0, 1, 1, 2, 1, 0, 2, 1, 0, 2])[index]];
    const show = age > 1 ? series[(index+age)%series.length] : series[[0, 3, 1, 0, 6, 5, 0, 10, 0, 1, 8][index]];
    const queue = [];
    let left = Math.round(targets[index] * 60 * (age > 1 ? 1 - (age - 1) * .13 : 1));
    function add(item, wanted = item.minutes) {
      if (!left) return;
      const minutes = Math.min(wanted, left);
      left -= minutes;
      queue.push({ item, duration: minutes * 60, runtime: (item.seasons ? wanted : item.minutes) * 60 });
    }
    for (let i = 0; i < (index === 0 ? 5 : 4); i++) add(favorite);
    const extraDune = current && profiles && user_id === 1;
    if (extraDune) { add(films[0]); add(films[0]); }
    for (let i = 0; i < (profiles ? 7 : 12); i++) add(show);
    for (const film of shuffle(films)) {
      if (film === favorite || (extraDune && film === films[0])) continue;
      add(film, random() > .21 ? film.minutes : Math.floor(10 + random() * 25));
    }
    while (left) for (const s of shuffle(series)) {
      if (s !== show) add(s, Math.floor(s.minutes * (.88 + random() * .12)));
    }
    // Alternate platforms across a two-week streak. Jan–Oct for the newer year.
    const dates = shuffle(Array.from({ length: current ? 304 : 365 }, (_, n) => n + 1).filter(d => d < 31 || d > 44));
    const first = Array.from({ length: 7 }, (_, i) => 31 + i * 2 + (profiles ? 1 : 0));
    const schedule = first.concat(dates.slice(0, queue.length - 7)).sort((a, b) => a - b);
    const played = shuffle(queue);
    const device = pick(['Apple TV', 'Android TV', 'Samsung TV', 'Roku']);
    played.forEach(({ item, duration, runtime }, i) => {
      const { title, rating_key, seasons } = item;
      const started = Date.UTC(year, 0, schedule[i], profiles ? 15 : 19, Math.floor(random() * 60)) / 1000;
      const platform = random() < .52 ? device : pick(['Chrome', 'iPhone', 'iPad', 'Android TV']);
      const transcode = random() < .09 + index % 4 * .11;
      const media_type = seasons ? 'episode' : 'movie';
      let season = 1, episode = 1;
      if (seasons) {
        const key = user_id + '-' + rating_key;
        const count = seen.get(key) || 0;
        seen.set(key, count + 1);
        episode += count % seasons.reduce((a, b) => a + b);
        while (episode > seasons[season - 1]) episode -= seasons[season++ - 1];
      }
      const code = 'S' + String(season).padStart(2, '0') + 'E' + String(episode).padStart(2, '0');
      if (profiles) silo.push({
        user_id, username: person.username, ...profiles[0], session_id: `${year}-${user_id}-${i}`,
        started_at: new Date(started * 1000).toISOString(), ended_at: new Date((started + duration) * 1000).toISOString(),
        device_platform: platform, play_method: transcode ? 'transcode' : 'direct_play',
        played_seconds: duration, duration_seconds: runtime, end_position_seconds: duration, completed: duration === runtime,
        media_type, media_title: seasons ? code : title, media_item_id: `${media_type}-local-${rating_key}-${code}`,
        ...(seasons && { series_title: title, season_number: season, episode_number: episode }),
      });
      else plex.push({
        user_id, friendly_name: person.friendly_name, started, duration, platform, media_type,
        transcode_decision: transcode ? 'transcode' : 'direct play', percent_complete: Math.round(100 * duration / runtime),
        ...(seasons ? { grandparent_title: title, grandparent_rating_key: rating_key,
          parent_media_index: season, media_index: episode, full_title: title + ' - ' + code }
          : { title, rating_key, full_title: title }),
      });
    });
  });
}

// Give the demo viewer repeat episodes, a comeback, a marathon and late-night
// screenings. Retain the original watch time and run the real aggregations.
const member=plex.filter(r=>r.user_id===1&&new Date(r.started*1000).getUTCFullYear()===currentYear);
const repeats=member.filter(r=>r.grandparent_title==='Severance');
for (const [i,row] of repeats.slice(-3).entries()) {
  row.parent_media_index=1;
  row.media_index=i+1;
  row.full_title='Severance - S01E0'+(i+1);
}
const secondChance=member.find(r=>r.title==='Paddington 2');
if (secondChance) Object.assign(secondChance,{title:films[0].title,full_title:films[0].title,rating_key:films[0].rating_key});
for (const [i,row] of member.entries()) {
  if(i%4===0) row.started-=18*3600;
}
let screening=Date.UTC(currentYear,7,4,9)/1000;
for(const name of ['Interstellar','The Matrix','Arrival','Oppenheimer','Inception']){
  const movie=member.find(r=>r.title===name);
  if(movie){movie.started=screening;screening+=movie.duration+600}
}
