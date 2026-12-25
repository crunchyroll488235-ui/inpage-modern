const P: Record<string, string> = {
  new: 'M4 1.5h5.5L13 5v9.5H4zM9.5 1.5V5H13', open: 'M1.5 13V3h4l1.5 2h6v2M1.5 13l2-6h11l-2 6z', save: 'M2 2h9.5L14 4.5V14H2zM5 2v4h5V2M4.5 14V9.5h7V14',
  print: 'M4 6V1.5h8V6M4 12H1.5V6h13v6H12M4 9.5h8v5H4z', preview: 'M3 1.5h7L13 4.500V8M3 1.500v13h4.500M10.500 13a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM12.300 12.300l2.200 2.200', pdf: 'M3 1.5h7l3 3v10H3zM5.500 8.500h5M5.500 11h5M5.500 6h2',
  undo: 'M5.5 3 2.500 6l3 3M2.500 6H10a3.500 3.500 0 0 1 0 7H6', redo: 'M10.500 3l3 3-3 3M13.500 6H6a3.500 3.500 0 0 0 0 7h4', find: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.700 10.700 14 14',
  right: 'M2 3h12M6 6.300h8M2 9.700h12M6 13h8', left: 'M2 3h12M2 6.300h8M2 9.700h12M2 13h8', center: 'M2 3h12M4 6.300h8M2 9.700h12M4 13h8', justify: 'M2 3h12M2 6.300h12M2 9.700h12M7 13h7', full: 'M2 3h12M2 6.300h12M2 9.700h12M2 13h12',
  para: 'M7 2.500h6M9 2.500v11M11.500 2.500v11M9 8H7a2.750 2.750 0 0 1 0-5.500', first: 'M4 3v10M12 3 7 8l5 5', prev: 'M10 3 5 8l5 5', next: 'M6 3l5 5-5 5', last: 'M12 3v10M4 3l5 5-5 5', close: 'M4 4l8 8M12 4l-8 8',
};
export const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 16 16" aria-hidden="true"><path d={P[name]} /></svg>;
