const sampleReceivers = [
  { id: 'sample-1', organization_type: 'receiver', name: 'Akshaya Aahara Foundation', kind: 'ngo', city: 'Mysuru', address: 'Siddartha Layout, Mysuru', verification_status: 'pending', latitude: 12.2958, longitude: 76.6394, sampleNeed: 100, sampleReceived: 20, requestId: 'need-1' },
  { id: 'sample-2', organization_type: 'receiver', name: 'Sri Ramakrishna Ashrama', kind: 'ashram', city: 'Mysuru', address: 'Yadavagiri, Mysuru', verification_status: 'pending', latitude: 12.3212, longitude: 76.6388, sampleNeed: 30, sampleReceived: 0, requestId: 'need-2' },
  { id: 'sample-3', organization_type: 'receiver', name: 'Avadhoota Datta Peetham (SGS Ashram)', kind: 'ashram', city: 'Mysuru', address: 'Datta Nagar, Mysuru', verification_status: 'pending', latitude: 12.2745, longitude: 76.6567, sampleNeed: 55, sampleReceived: 10, requestId: 'need-3' },
  { id: 'sample-4', organization_type: 'receiver', name: 'Sri Sai Spiritual Centre Trust', kind: 'ngo', city: 'Bengaluru', address: 'Thyagarajanagar, Bengaluru', verification_status: 'pending', latitude: 12.9246, longitude: 77.5664, sampleNeed: 45, sampleReceived: 0, requestId: 'need-4' },
  { id: 'sample-5', organization_type: 'receiver', name: 'Mahalakshmi Old Age Home', kind: 'old_age_home', city: 'Bengaluru', address: 'Basaveshwara Nagar, Bengaluru', verification_status: 'pending', latitude: 13.0021, longitude: 77.5448, sampleNeed: 65, sampleReceived: 0, requestId: 'need-5' },
  { id: 'sample-6', organization_type: 'receiver', name: 'Angels Orphanage', kind: 'orphanage', city: 'Bengaluru', address: 'Shivaji Nagar, Bengaluru', verification_status: 'pending', latitude: 12.9857, longitude: 77.6056, sampleNeed: 80, sampleReceived: 35, requestId: 'need-6' },
];

export const demoSeed = {
  organizations: [{ id: 'demo-hotel', organization_type: 'donor', name: 'Green Leaf Convention Hall', kind: 'convention_hall', city: 'Bengaluru', address: 'Jayanagar, Bengaluru', verification_status: 'pending', latitude: 12.9252, longitude: 77.5838 }, ...sampleReceivers],
  donations: [
    { id: 'demo-food-1', donor_org_id: 'demo-hotel', food_name: 'Vegetarian lunch packs', food_type: 'vegetarian', quantity: 45, quantity_unit: 'meals', safe_until: new Date(Date.now() + 4 * 3600000).toISOString(), status: 'available', organization: { id: 'demo-hotel', name: 'Green Leaf Convention Hall', city: 'Bengaluru', latitude: 12.9716, longitude: 77.5946 } },
    { id: 'demo-food-2', donor_org_id: 'demo-hotel', food_name: 'Idli and chutney', food_type: 'vegetarian', quantity: 80, quantity_unit: 'meals', safe_until: new Date(Date.now() + 3 * 3600000).toISOString(), status: 'in_transit', receiver_org_id: 'sample-1', organization: { id: 'demo-hotel', name: 'Green Leaf Convention Hall', city: 'Mysuru', latitude: 12.2958, longitude: 76.6394 }, receiver: sampleReceivers[0], sampleDelivered: true },
  ],
  requests: sampleReceivers.map((org) => ({ id: org.requestId, receiver_org_id: org.id, quantity: org.sampleNeed, received_quantity: org.sampleReceived, quantity_unit: 'meals', status: 'open', needed_by: new Date(Date.now() + 5 * 3600000).toISOString(), organization: org })),
  allocations: [
    { id: 'demo-allocation-1', donation_id: 'demo-food-2', request_id: 'need-1', quantity: 40, status: 'in_transit', donation: { id: 'demo-food-2', food_name: 'Idli and chutney', quantity: 40, quantity_unit: 'meals', organization: { id: 'demo-hotel', name: 'Green Leaf Convention Hall', city: 'Mysuru', latitude: 12.2958, longitude: 76.6394 } }, request: { organization: sampleReceivers[0] }, events: [{ status: 'collected', latitude: 12.2958, longitude: 76.6394, recorded_at: new Date(Date.now() - 300000).toISOString() }, { status: 'in_transit', latitude: 12.3064, longitude: 76.6418, recorded_at: new Date().toISOString() }] },
  ],
};

export const samplePartnersNotice = 'Karnataka organisation examples and all quantities in demo mode are illustrative only. They are not verified FoodBridge partners or confirmed food requests.';
