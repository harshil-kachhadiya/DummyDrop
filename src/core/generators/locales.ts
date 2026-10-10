import type { Rng } from './rng';

export type LocaleId = 'IN' | 'US' | 'GB' | 'CA' | 'AU';
export const LOCALE_IDS: readonly LocaleId[] = ['IN', 'US', 'GB', 'CA', 'AU'];

export interface City {
  city: string;
  state: string;
  /** Postal prefix (IN/US: leading digits, GB/CA: leading letters, AU: "lo-hi" range). */
  postal: string;
  /** India only: GST state code. */
  gst?: string;
}

export interface Locale {
  id: LocaleId;
  label: string;
  country: string;
  dialCode: string;
  firstNames: readonly string[];
  lastNames: readonly string[];
  cities: readonly City[];
  streets: readonly string[];
  address2: readonly string[];
  companySuffixes: readonly string[];
  /** Preferred text format for dates: DMY or MDY. */
  dateOrder: 'DMY' | 'MDY';
  phone(rng: Rng): string;
  postalCode(rng: Rng, city: City): string;
  /** Phone digits -> international form with the dial code. */
  intlPhone(national: string): string;
}

const GB_LETTERS = 'ABDEFGHJLNPQRSTUWXYZ';
const CA_REST = 'ABCEGHJKLMNPRSTVWXYZ';

const US_AREAS = ['212', '415', '312', '206', '303', '404', '305', '617', '512', '646'];
const CA_AREAS = ['416', '604', '403', '514', '613', '204', '902'];

const usLike = (areas: readonly string[]) => (rng: Rng) =>
  // 555-01xx is the range reserved for fictional numbers.
  `${rng.pick(areas)}55501${rng.digits(2)}`;

export const LOCALES: Record<LocaleId, Locale> = {
  IN: {
    id: 'IN',
    label: 'India',
    country: 'India',
    dialCode: '+91',
    firstNames: [
      'Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Rohan', 'Karan', 'Rahul', 'Amit', 'Vikram', 'Siddharth',
      'Nikhil', 'Rajesh', 'Suresh', 'Manish', 'Harsh', 'Yash', 'Ishaan', 'Kabir', 'Pranav', 'Ananya',
      'Diya', 'Isha', 'Kavya', 'Meera', 'Neha', 'Priya', 'Riya', 'Sneha', 'Pooja', 'Anjali',
      'Divya', 'Shruti', 'Nisha', 'Tanvi', 'Aditi', 'Swati', 'Kritika', 'Radhika', 'Simran', 'Deepak',
    ],
    lastNames: [
      'Sharma', 'Patel', 'Singh', 'Kumar', 'Gupta', 'Mehta', 'Joshi', 'Reddy', 'Nair', 'Iyer',
      'Shah', 'Desai', 'Verma', 'Mishra', 'Chopra', 'Kapoor', 'Malhotra', 'Bose', 'Banerjee', 'Rao',
      'Pillai', 'Menon', 'Agarwal', 'Jain', 'Trivedi', 'Pandey', 'Yadav', 'Kulkarni', 'Deshmukh', 'Bhatt',
      'Thakur', 'Saxena', 'Khanna', 'Sinha', 'Chauhan',
    ],
    cities: [
      { city: 'Mumbai', state: 'Maharashtra', postal: '400', gst: '27' },
      { city: 'Pune', state: 'Maharashtra', postal: '411', gst: '27' },
      { city: 'Nagpur', state: 'Maharashtra', postal: '440', gst: '27' },
      { city: 'New Delhi', state: 'Delhi', postal: '110', gst: '07' },
      { city: 'Bengaluru', state: 'Karnataka', postal: '560', gst: '29' },
      { city: 'Chennai', state: 'Tamil Nadu', postal: '600', gst: '33' },
      { city: 'Coimbatore', state: 'Tamil Nadu', postal: '641', gst: '33' },
      { city: 'Hyderabad', state: 'Telangana', postal: '500', gst: '36' },
      { city: 'Kolkata', state: 'West Bengal', postal: '700', gst: '19' },
      { city: 'Ahmedabad', state: 'Gujarat', postal: '380', gst: '24' },
      { city: 'Surat', state: 'Gujarat', postal: '395', gst: '24' },
      { city: 'Vadodara', state: 'Gujarat', postal: '390', gst: '24' },
      { city: 'Jaipur', state: 'Rajasthan', postal: '302', gst: '08' },
      { city: 'Lucknow', state: 'Uttar Pradesh', postal: '226', gst: '09' },
      { city: 'Chandigarh', state: 'Chandigarh', postal: '160', gst: '04' },
      { city: 'Kochi', state: 'Kerala', postal: '682', gst: '32' },
      { city: 'Indore', state: 'Madhya Pradesh', postal: '452', gst: '23' },
      { city: 'Bhopal', state: 'Madhya Pradesh', postal: '462', gst: '23' },
      { city: 'Patna', state: 'Bihar', postal: '800', gst: '10' },
      { city: 'Visakhapatnam', state: 'Andhra Pradesh', postal: '530', gst: '37' },
    ],
    streets: [
      'MG Road', 'Nehru Nagar Main Road', 'Station Road', 'Gandhi Marg', 'Lake View Road', 'Park Street',
      'Residency Road', 'Sector 21 Main Road', 'Civil Lines', 'Ring Road', 'Temple Road', 'Market Road',
    ],
    address2: ['Near City Mall', 'Opposite Central Park', 'Behind Bus Stand', 'Near Metro Station', 'Sunrise Apartments', 'Green Valley Society'],
    companySuffixes: ['Technologies Pvt Ltd', 'Solutions Pvt Ltd', 'Enterprises', 'Industries Ltd', 'Infotech Pvt Ltd', 'Services LLP'],
    dateOrder: 'DMY',
    phone: (rng) => rng.chars(1, '6789') + rng.digits(9),
    postalCode: (rng, c) => c.postal + rng.digits(3),
    intlPhone: (n) => `+91${n}`,
  },
  US: {
    id: 'US',
    label: 'United States',
    country: 'United States',
    dialCode: '+1',
    firstNames: [
      'James', 'Emma', 'Liam', 'Olivia', 'Noah', 'Ava', 'Ethan', 'Sophia', 'Mason', 'Isabella',
      'Lucas', 'Mia', 'Logan', 'Amelia', 'Henry', 'Harper', 'Jack', 'Evelyn', 'Daniel', 'Grace',
      'Samuel', 'Chloe', 'Owen', 'Natalie', 'Caleb', 'Hannah', 'Ryan', 'Lily', 'Nathan', 'Zoe',
    ],
    lastNames: [
      'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Miller', 'Davis', 'Wilson', 'Anderson', 'Taylor',
      'Thomas', 'Moore', 'Martin', 'Jackson', 'Thompson', 'White', 'Harris', 'Clark', 'Lewis', 'Walker',
      'Hall', 'Allen', 'Young', 'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Nelson',
    ],
    cities: [
      { city: 'New York', state: 'New York', postal: '100' },
      { city: 'Los Angeles', state: 'California', postal: '900' },
      { city: 'Chicago', state: 'Illinois', postal: '606' },
      { city: 'Houston', state: 'Texas', postal: '770' },
      { city: 'Seattle', state: 'Washington', postal: '981' },
      { city: 'Boston', state: 'Massachusetts', postal: '021' },
      { city: 'Miami', state: 'Florida', postal: '331' },
      { city: 'Denver', state: 'Colorado', postal: '802' },
      { city: 'Austin', state: 'Texas', postal: '787' },
      { city: 'Atlanta', state: 'Georgia', postal: '303' },
    ],
    streets: ['Main Street', 'Oak Avenue', 'Maple Drive', 'Cedar Lane', 'Elm Street', 'Park Avenue', 'Washington Boulevard', 'Sunset Road'],
    address2: ['Apt 4B', 'Suite 210', 'Unit 12', 'Floor 3', 'Apt 7C', 'Suite 500'],
    companySuffixes: ['Inc', 'LLC', 'Group', 'Labs Inc', 'Systems LLC', 'Partners'],
    dateOrder: 'MDY',
    phone: usLike(US_AREAS),
    postalCode: (rng, c) => c.postal + rng.digits(2),
    intlPhone: (n) => `+1${n}`,
  },
  GB: {
    id: 'GB',
    label: 'United Kingdom',
    country: 'United Kingdom',
    dialCode: '+44',
    firstNames: [
      'Oliver', 'George', 'Harry', 'Jack', 'Charlie', 'Thomas', 'Oscar', 'William', 'Amelia', 'Olivia',
      'Isla', 'Emily', 'Poppy', 'Ava', 'Isabella', 'Jessica', 'Freddie', 'Alfie', 'Archie', 'Lily',
    ],
    lastNames: [
      'Taylor', 'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Robinson', 'Thompson', 'Hughes',
      'Edwards', 'Green', 'Hall', 'Wood', 'Harrison', 'Clarke', 'Jackson', 'Turner', 'Cooper', 'Ward',
    ],
    cities: [
      { city: 'London', state: 'England', postal: 'EC' },
      { city: 'Manchester', state: 'England', postal: 'M' },
      { city: 'Birmingham', state: 'England', postal: 'B' },
      { city: 'Leeds', state: 'England', postal: 'LS' },
      { city: 'Bristol', state: 'England', postal: 'BS' },
      { city: 'Liverpool', state: 'England', postal: 'L' },
      { city: 'Glasgow', state: 'Scotland', postal: 'G' },
      { city: 'Edinburgh', state: 'Scotland', postal: 'EH' },
    ],
    streets: ['High Street', 'Church Road', 'Station Road', 'Victoria Road', 'Green Lane', 'Mill Lane', 'Queens Road'],
    address2: ['Flat 2', 'Flat 5B', 'Apartment 9', 'Floor 1', 'Flat 12'],
    companySuffixes: ['Ltd', 'Limited', 'Group Ltd', 'Solutions Ltd', 'Partners LLP'],
    dateOrder: 'DMY',
    phone: (rng) => `07700900${rng.digits(3)}`,
    postalCode: (rng, c) =>
      `${c.postal}${rng.int(1, 9)} ${rng.int(1, 9)}${rng.chars(2, GB_LETTERS)}`,
    intlPhone: (n) => `+44${n.slice(1)}`,
  },
  CA: {
    id: 'CA',
    label: 'Canada',
    country: 'Canada',
    dialCode: '+1',
    firstNames: [
      'Liam', 'Noah', 'Emma', 'Olivia', 'Lucas', 'Charlotte', 'Benjamin', 'Ethan', 'Chloe', 'Nathan',
      'Jacob', 'Sophie', 'Logan', 'Alexis', 'Felix', 'Camille', 'Mathieu', 'Julien', 'Amelie', 'Emily',
    ],
    lastNames: [
      'Tremblay', 'Roy', 'Gagnon', 'Smith', 'Martin', 'Bouchard', 'Wilson', 'MacDonald', 'Campbell', 'Stewart',
      'Clarke', 'Fraser', 'Anderson', 'Lavoie', 'Pelletier', 'Murphy', 'Cote', 'Gauthier', 'Morin', 'Fortin',
    ],
    cities: [
      { city: 'Toronto', state: 'Ontario', postal: 'M' },
      { city: 'Ottawa', state: 'Ontario', postal: 'K' },
      { city: 'Vancouver', state: 'British Columbia', postal: 'V' },
      { city: 'Calgary', state: 'Alberta', postal: 'T' },
      { city: 'Montreal', state: 'Quebec', postal: 'H' },
      { city: 'Winnipeg', state: 'Manitoba', postal: 'R' },
      { city: 'Halifax', state: 'Nova Scotia', postal: 'B' },
    ],
    streets: ['Maple Street', 'King Street', 'Queen Street', 'Yonge Street', 'Elm Avenue', 'Lakeshore Road'],
    address2: ['Unit 4', 'Suite 301', 'Apt 8', 'Unit 15'],
    companySuffixes: ['Inc.', 'Ltd.', 'Corp.', 'Group Inc.'],
    dateOrder: 'MDY',
    phone: usLike(CA_AREAS),
    postalCode: (rng, c) =>
      `${c.postal}${rng.int(0, 9)}${rng.chars(1, CA_REST)} ${rng.int(0, 9)}${rng.chars(1, CA_REST)}${rng.int(0, 9)}`,
    intlPhone: (n) => `+1${n}`,
  },
  AU: {
    id: 'AU',
    label: 'Australia',
    country: 'Australia',
    dialCode: '+61',
    firstNames: [
      'Jack', 'Oliver', 'William', 'Noah', 'Charlotte', 'Olivia', 'Isla', 'Mia', 'Lachlan', 'Mitchell',
      'Chloe', 'Matilda', 'Hamish', 'Ruby', 'Jackson', 'Archie', 'Harper', 'Zoe', 'Riley', 'Ella',
    ],
    lastNames: [
      'Smith', 'Jones', 'Williams', 'Brown', 'Wilson', 'Taylor', 'Anderson', 'Thompson', 'Walker', 'White',
      'Harris', 'Martin', 'Ryan', 'Kelly', 'Murray', 'Campbell', 'Stewart', 'Mitchell', 'Reid', 'Hughes',
    ],
    cities: [
      { city: 'Sydney', state: 'New South Wales', postal: '2000-2234' },
      { city: 'Melbourne', state: 'Victoria', postal: '3000-3207' },
      { city: 'Brisbane', state: 'Queensland', postal: '4000-4207' },
      { city: 'Perth', state: 'Western Australia', postal: '6000-6199' },
      { city: 'Adelaide', state: 'South Australia', postal: '5000-5199' },
      { city: 'Canberra', state: 'Australian Capital Territory', postal: '2600-2618' },
      { city: 'Hobart', state: 'Tasmania', postal: '7000-7009' },
    ],
    streets: ['George Street', 'Collins Street', 'Elizabeth Street', 'Beach Road', 'Station Street', 'Park Road'],
    address2: ['Unit 3', 'Unit 12', 'Level 2', 'Apartment 6'],
    companySuffixes: ['Pty Ltd', 'Group Pty Ltd', 'Holdings', 'Solutions Pty Ltd'],
    dateOrder: 'DMY',
    phone: (rng) => `0491570${rng.digits(3)}`,
    postalCode: (rng, c) => {
      const [lo, hi] = c.postal.split('-').map(Number) as [number, number];
      return String(rng.int(lo, hi));
    },
    intlPhone: (n) => `+61${n.slice(1)}`,
  },
};

export const COMPANY_WORDS = [
  'Bluepeak', 'Northwind', 'Silverline', 'Brightpath', 'Evergreen', 'Cloudnine', 'Orbit', 'Pinnacle',
  'Horizon', 'Summit', 'Lumina', 'Zenith', 'Quantum', 'Vertex', 'Nimbus', 'Catalyst', 'Meridian', 'Apex',
];

export const JOB_TITLES = [
  'Software Engineer', 'Product Manager', 'Data Analyst', 'UX Designer', 'Marketing Manager',
  'Sales Executive', 'Business Analyst', 'Project Manager', 'QA Engineer', 'DevOps Engineer',
  'Accountant', 'HR Manager', 'Operations Lead', 'Customer Success Manager', 'Content Writer',
  'Financial Analyst', 'Technical Writer', 'Engineering Manager', 'Graphic Designer', 'Consultant',
];

export const BANK_CODES = ['HDFC', 'ICIC', 'SBIN', 'UTIB', 'KKBK', 'PUNB', 'BARB', 'IDIB', 'CNRB', 'UBIN'];

export const LOREM_WORDS = (
  'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore ' +
  'magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo ' +
  'consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint ' +
  'occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'
).split(' ');

