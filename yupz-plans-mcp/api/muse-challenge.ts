export default function handler(_req: any, res: any) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.status(200).send('muse-challenge=68cde56bfd8a59d23c1ffe3f261a2389b3780dbb50a73f61ee99eabfb0addd84');
}
