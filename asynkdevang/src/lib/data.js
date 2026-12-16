// Central mock data store — swap for real API calls when a backend is wired up.

export const currentUser = {
  name: 'Devang123',
  role: 'Site Admin',
  initials: 'D',
}

export const projects = [
  {
    id: 'p1',
    name: 'Aniketnewtesting2',
    client: '',
    status: 'Planning',
    location: 'No location specified',
    started: '2026-08-04',
    hasWorkOrder: false,
  },
  {
    id: 'p2',
    name: '1245',
    client: 'HIR',
    status: 'Planning',
    location: 'No location specified',
    started: '2026-08-03',
    hasWorkOrder: false,
  },
  {
    id: 'p3',
    name: 'Rustomjee 180 Bay View Jariwala',
    client: 'Manish Nakum',
    status: 'Planning',
    location: 'Smriti Narvekar, 43, Takandas H. Kataria Marg, Rao Wadi, Matunga West, Mumbai, 400016',
    started: '2026-06-15',
    hasWorkOrder: false,
  },
  {
    id: 'p4',
    name: 'Zola - Dr LH Hospital',
    client: 'Hiranandani - HGP',
    status: 'Planning',
    location: 'Dr. L. H. Hiranandani Hospital, Cavendish Street, Powai, Mumbai, 400076',
    started: '2026-06-01',
    hasWorkOrder: true,
  },
  {
    id: 'p5',
    name: 'Bridge Wood',
    client: 'Gamma',
    status: 'Planning',
    location: 'Kalyan Bhiwandi Road, Kon, Bhiwandi, Thane, 421308',
    started: '2026-05-01',
    hasWorkOrder: false,
  },
  {
    id: 'p6',
    name: 'Green Wood',
    client: 'Gamma',
    status: 'Planning',
    location: 'Kalyan Bhiwandi Road, Kon, Bhiwandi, Thane, 421308',
    started: '2026-05-01',
    hasWorkOrder: false,
  },
]

export const dashboardStats = {
  vendors: { value: 0, delta: 0 },
  purchaseOrders: { value: 0, delta: 0 },
  samples: { value: 1, delta: 1 },
  mirs: { value: 0, delta: 0 },
  itrs: { value: 0, delta: 0 },
}

export const entityOverview = [
  { name: 'Vendors', value: 0 },
  { name: 'POs', value: 0 },
  { name: 'Samples', value: 1 },
  { name: 'MIRs', value: 0 },
  { name: 'ITRs', value: 0 },
]

export const boqItems = [
  {
    id: 'b1',
    description: 'ITC wall mounting type European WC',
    section: 'Plumbing-Sanitary fixtures - D wing 1 AU',
    itemCode: '(1)',
    floor: '',
    unit: 'NOS',
    orgQty: 430,
    used: 24,
    remaining: 406,
    rate: 522.5,
    amount: 224675,
  },
  {
    id: 'b2',
    description: 'ITC Concealed Cistern for wall hung WC',
    section: 'Plumbing-Sanitary fixtures - D wing 1 AU',
    itemCode: '(2)',
    floor: '',
    unit: 'NOS',
    orgQty: 430,
    used: 36,
    remaining: 394,
    rate: 522.5,
    amount: 224675,
  },
  {
    id: 'b3',
    description: 'ITC floor mounting type european WC',
    section: 'Plumbing-Sanitary fixtures - D wing 1 AU',
    itemCode: '(3)',
    floor: '',
    unit: 'NOS',
    orgQty: 5,
    used: 0,
    remaining: 5,
    rate: 1900,
    amount: 9500,
  },
  {
    id: 'b4',
    description: 'ITC floor mounting single piece WC with UF cistern',
    section: 'Plumbing-Sanitary fixtures - D wing 1 AU',
    itemCode: '(4)',
    floor: '',
    unit: 'NOS',
    orgQty: 65,
    used: 0,
    remaining: 65,
    rate: 950,
    amount: 61750,
  },
  {
    id: 'b5',
    description: 'CP fittings - single lever basin mixer with popup waste',
    section: 'Plumbing-CP Fittings - D wing 1 AU',
    itemCode: '(5)',
    floor: '',
    unit: 'NOS',
    orgQty: 220,
    used: 48,
    remaining: 172,
    rate: 1875,
    amount: 412500,
  },
]

export const samples = [
  { id: 'asfasf', building: 'Aniketnewtesting2', site: 'asvasv', flats: 4, status: 'Pending Review' },
]

export const purchaseRequests = []

export const vendors = [
  { id: 'v1', name: 'Sagar Sanitaryware Co.', category: 'Plumbing', contact: '+91 98200 11122', rating: 4.6, status: 'Active' },
  { id: 'v2', name: 'Everest Tiles & Marbles', category: 'Flooring', contact: '+91 98192 55810', rating: 4.2, status: 'Active' },
  { id: 'v3', name: 'BrightSpark Electricals', category: 'Electrical', contact: '+91 90040 33221', rating: 3.9, status: 'On Hold' },
  { id: 'v4', name: 'Solid Core Hardware', category: 'Hardware', contact: '+91 88888 44556', rating: 4.8, status: 'Active' },
]

export const purchaseOrders = [
  { id: 'PO-2026-014', vendor: 'Sagar Sanitaryware Co.', items: 6, amount: 224675, status: 'Issued', date: '2026-07-28' },
  { id: 'PO-2026-013', vendor: 'Everest Tiles & Marbles', items: 3, amount: 98500, status: 'Delivered', date: '2026-07-21' },
]

export const attendanceLog = [
  { id: 'a1', name: 'Ramesh Yadav', role: 'Site Supervisor', checkIn: '08:52 AM', checkOut: '—', status: 'Present' },
  { id: 'a2', name: 'Suresh Patil', role: 'Plumber', checkIn: '09:04 AM', checkOut: '—', status: 'Present' },
  { id: 'a3', name: 'Devang123', role: 'Site Admin', checkIn: '08:40 AM', checkOut: '—', status: 'Present' },
]

export const inventory = [
  { id: 'i1', item: 'European WC (ITC)', quantity: 40, unit: 'NOS', location: 'D Wing Store', updated: '2026-08-02' },
  { id: 'i2', item: 'CP Basin Mixer', quantity: 65, unit: 'NOS', location: 'Central Store', updated: '2026-08-01' },
]
