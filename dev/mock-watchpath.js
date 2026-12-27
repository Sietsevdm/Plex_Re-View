// Deliberately small, fictional catalog for the local demo. Watchpath serves
// the same two paths, a public catalog and a hash-routed viewer interface.
const movie = (title, year) => ({ key: title, type: 'movie', title, year });
const season = (name, n, episodes) => ({
  key: name + n, type: 'tv', title: name + ' (Season ' + n + ')', seasons: [n], expected: episodes,
});
const catalog = [
  ['dune', 'Dune', movie('Dune', 2021), movie('Dune: Part Two', 2024)],
  ['starwars', 'Star Wars', movie('Rogue One', 2016), season('Andor', 1, 12), season('Andor', 2, 12)],
  ['mad-max', 'Mad Max', movie('Mad Max: Fury Road', 2015), movie('Furiosa', 2024)],
  ['breaking-bad', 'Breaking Bad', season('Breaking Bad', 1, 7), season('Breaking Bad', 2, 13), season('Better Call Saul', 1, 10)],
  ['startrek', 'Star Trek', movie('Star Trek', 2009), movie('Star Trek Into Darkness', 2013)],
  ['john-wick', 'John Wick', movie('John Wick', 2014), movie('John Wick: Chapter 2', 2017)],
  ['godfather', 'The Godfather', movie('The Godfather', 1972), movie('The Godfather Part II', 1974)],
].map(([id, name, ...nodes]) => ({ id, name, nodes }));

export function watchpathDemo(res, path) {
  if (path === '/watchpath/catalog.json') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(catalog));
  }
  if (path !== '/watchpath/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Watchpath · Local demo</title>
    <style>
      html{background:radial-gradient(ellipse at top left,#30151d,transparent 58%),#0a0b0f;min-height:100%}
      body{color:#f9f8f6;margin:10vh auto;font:17px/1.5 system-ui;max-width:660px;padding:24px}
      b{color:#ff6771;text-transform:uppercase;letter-spacing:2px;font-size:13px}
      h1{font-size:clamp(34px,8vw,60px);letter-spacing:-.04em;margin:8px 0}
      a,li{color:inherit;text-decoration:none;padding:12px 0;border-bottom:1px solid #fff2}
      a{display:block}a:hover{color:#ff6771}li::marker{color:#ff6771}p{color:#bec0ce}
    </style>
    <b>Watchpath · Local demo</b>
    <section id="franchises"><h1>Franchises</h1>${catalog.map(p => `<a href="#watch/${p.id}">${p.name} →</a>`).join('')}</section>
    ${catalog.map(p => `<section hidden id="watch/${p.id}"><h1>${p.name}</h1>
      <p>Sample release order</p><ol>${p.nodes.map(n => `<li>${n.title}</li>`).join('')}</ol>
      <a href="#franchises">← Browse franchises</a></section>`).join('')}
    <p>This offline demo shows a sample of each franchise. Your own Watchpath server opens the full guide.</p>
    <script>
      function show(){
        const selected=document.getElementById(location.hash.slice(1))||document.getElementById('franchises');
        for(const section of document.querySelectorAll('section')) section.hidden=section!==selected;
      }
      window.addEventListener('hashchange',show);
      show();
    </script>`);
}
