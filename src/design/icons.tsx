const paths = {
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4.5 12 5 5 10-10',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  next: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm13 0a3 3 0 1 0-6 0 3 3 0 1 0 6 0Z',
  history: 'M4 18V5m0 13h16M7 14l4-4 4 2 5-6',
  more: 'M5 12h.01m7 0h.01m7 0h.01',
  timer: 'M9 2h6m-3 6v4l3 2m3-9 1.5-1.5M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0V4Zm0 1H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v6m-4 1h8',
  notes: 'M6 4h9l3 3v13H6V4Zm3 7h6m-6 4h6',
  swap: 'M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4',
  home: 'm3 11 9-8 9 8v9h-6v-6H9v6H3z',
  program: 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2',
  calendar: 'M6 3v4M18 3v4M4 10h16M4 5h16v16H4zM8 14h2m4 0h2m-8 3h2',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4zm11 6a3 3 0 1 0-6 0 3 3 0 1 0 6 0z',
  settings: 'M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4',
  ruler: 'M4 15 15 4l5 5L9 20zm6-6 2 2m1-5 2 2m-8 4 2 2',
  archive: 'M5 8h14v12H5M3 4h18v4H3zM9 12h6',
  lift: 'M2 12h20M6 7v10m3-8v6m6-6v6m3-8v10',
  search: 'M15 15l5 5m-3-10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Z',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  arrowUp: 'M12 19V5m-6 6 6-6 6 6',
  arrowDown: 'M12 5v14m-6-6 6 6 6-6',
  flame: 'M12 22c5 0 8-3 8-7 0-3-2-5-4-7l-1 3c0-4-2-6-4-9 0 4-1 6-4 9-2 2-3 3-3 6 0 3 3 5 8 5Z',
};

export type IconName = keyof typeof paths;

export function IconSprite() {
  return <svg className="gym-icon-sprite" aria-hidden="true">
    {Object.entries(paths).map(([name,path]) => <symbol id={'gym-' + name} key={name} viewBox="0 0 24 24"><path d={path}/></symbol>)}
  </svg>;
}

export function Icon({name}: {name: IconName}) {
  return <svg className="gym-icon" aria-hidden="true" viewBox="0 0 24 24"><use href={'#gym-' + name}/></svg>;
}
