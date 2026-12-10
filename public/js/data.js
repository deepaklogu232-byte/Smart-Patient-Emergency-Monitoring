/**
 * public/js/data.js
 * -----------------------------------------------------------------------------
 * Static hospital reference catalog for the frontend (departments, services,
 * and clearly fictional sample doctors). Keeping this in its own module avoids
 * cluttering UI logic.
 * -----------------------------------------------------------------------------
 */

window.HOSPITAL_DATA = {
  hospitalName: 'BlueCrest Medical Center',
  tagline: 'Compassionate Care, Modern Medicine',
  contact: {
    address: '420 Meridian Health Avenue, Academic District, Metro City 560001',
    emergencyPhone: '+1 (555) 019-9110 (24/7 Emergency)',
    generalPhone: '+1 (555) 019-4000',
    email: 'care@bluecrest-demo.edu',
    hours: 'OPD: Mon - Sat, 8:00 AM - 8:00 PM | Emergency: 24/7'
  },
  services: [
    {
      icon: 'emergency',
      title: '24/7 Emergency & Trauma',
      description: 'Rapid-response triage bays, critical care monitoring, and round-the-clock emergency physicians.'
    },
    {
      icon: 'lab',
      title: 'Diagnostics & Imaging',
      description: 'Digital X-ray, MRI, ultrasound, and automated clinical pathology lab reporting.'
    },
    {
      icon: 'outpatient',
      title: 'Outpatient Consultations',
      description: 'Scheduled specialist clinics with integrated digital patient records and follow-up tracking.'
    },
    {
      icon: 'surgery',
      title: 'Minimally Invasive Surgery',
      description: 'Modern modular operating suites equipped for orthopedic, cardiac, and general procedures.'
    },
    {
      icon: 'pharmacy',
      title: 'In-House Pharmacy',
      description: 'Dispensing verified prescriptions with clinical dosage counseling and allergy checks.'
    },
    {
      icon: 'pediatrics',
      title: 'Maternity & Child Care',
      description: 'Dedicated neonatal support, pediatric immunization clinics, and family-centered recovery rooms.'
    }
  ],
  departments: [
    {
      name: 'Cardiology',
      head: 'Dr. Elena Vance (Fictional)',
      summary: 'Preventive heart care, ECG/echocardiography, hypertension, and cardiac rehabilitation.',
      doctors: ['Dr. Elena Vance', 'Dr. Samuel Carter']
    },
    {
      name: 'Neurology',
      head: 'Dr. Marcus Sterling (Fictional)',
      summary: 'Migraine management, stroke care, nerve conduction studies, and neuro-rehabilitation.',
      doctors: ['Dr. Marcus Sterling', 'Dr. Priya Nair']
    },
    {
      name: 'Orthopedics',
      head: 'Dr. Hannah Brooks (Fictional)',
      summary: 'Joint care, sports injury recovery, fracture clinics, and physical therapy coordination.',
      doctors: ['Dr. Hannah Brooks', 'Dr. Kevin Morales']
    },
    {
      name: 'Pediatrics',
      head: 'Dr. Nora Patel (Fictional)',
      summary: 'Routine child wellness exams, immunizations, adolescent medicine, and acute care.',
      doctors: ['Dr. Nora Patel', 'Dr. Lucas Bennett']
    },
    {
      name: 'General Medicine',
      head: 'Dr. Arthur Reid (Fictional)',
      summary: 'Comprehensive primary care, chronic illness management, and preventive health screenings.',
      doctors: ['Dr. Arthur Reid', 'Dr. Claire Foster']
    },
    {
      name: 'Dermatology',
      head: 'Dr. Sophia Lin (Fictional)',
      summary: 'Clinical skin evaluations, allergy testing, eczema therapy, and minor dermatologic care.',
      doctors: ['Dr. Sophia Lin', 'Dr. Daniel Okafor']
    }
  ]
};
