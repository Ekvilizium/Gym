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
