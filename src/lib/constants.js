// Tamil Nadu government holidays, 2027
export const HOLIDAYS = {
  '2027-01-01': "New Year's Day",
  '2027-01-15': 'Pongal',
  '2027-01-16': 'Thiruvalluvar Day',
  '2027-01-17': 'Uzhavar Thirunal',
  '2027-01-22': 'Thaipoosam',
  '2027-01-26': 'Republic Day',
  '2027-03-10': 'Ramzan',
  '2027-03-26': 'Good Friday',
  '2027-04-07': "Telugu New Year's Day",
  '2027-04-14': 'Tamil New Year',
  '2027-04-19': 'Mahavir Jayanti',
  '2027-05-01': 'May Day',
  '2027-05-17': 'Bakrid',
  '2027-06-15': 'Muharram',
  '2027-08-15': 'Independence Day and Milad-un-Nabi',
  '2027-08-25': 'Krishna Jayanthi',
  '2027-09-04': 'Vinayagar Chathurthi',
  '2027-10-02': 'Gandhi Jayanti',
  '2027-10-08': 'Ayudha Pooja',
  '2027-10-09': 'Vijayadasami',
  '2027-10-28': 'Deepavali',
  '2027-12-25': 'Christmas',
}

// Calendar colours. "idea" is only used for labels, ideas have no dates.
export const TYPES = { daily: 'Tasks', hack: 'Hackathons', acad: 'Academic', trip: 'Travel', proj: 'Projects' }

// Archive sections: label and colour
export const ARCHIVE = {
  tasks: ['Tasks', 'daily'],
  projects: ['Projects', 'proj'],
  ideas: ['Ideas', 'idea'],
  trips: ['Trips', 'trip'],
  checkout: ['Check out', 'acad'],
  spends: ['Money', 'money'],
  diary: ['Diary', 'hack'],
}

export const KINDS = {
  hackathon: 'Hackathon',
  event: 'Event I organise',
  college: 'College',
  internship: 'Internship',
  freelance: 'Freelance',
  personal: 'Personal',
}
export const RESULTS = { '': 'Not added yet', won: 'Won', placed: 'Runner-up or prize', shortlisted: 'Shortlisted', joined: 'Took part', no: 'Not selected' }
export const DAYS = { 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday' }
const HACK_STATUS = {
  found: 'Found',
  registered: 'Registered',
  submitted: 'Submitted',
  waiting: 'Waiting for result',
  done: 'Done',
}
const OTHER_STATUS = { active: 'Active', paused: 'Paused', done: 'Done' }
export const statusesFor = (kind) => (kind === 'hackathon' ? HACK_STATUS : OTHER_STATUS)

export const TICKET = { book: 'To book', wait: 'Waitlisted', conf: 'Confirmed', skip: 'Not travelling' }
export const BOOKING_DAYS = 60

export const CATEGORIES = ['Food', 'Travel', 'College', 'Projects', 'Subscriptions', 'Fun', 'Other']
export const CATEGORY_WORDS = {
  Food: /lunch|dinner|breakfast|\btea\b|coffee|juice|snack|food|biriyani|biryani|dosa|idli|parotta|canteen|\bmess\b|swiggy|zomato|saap|sapad|சாப்|டீ|காபி|உணவு/i,
  Travel: /\bbus\b|\bauto\b|metro|train|petrol|uber|\bola\b|rapido|\bcab\b|ticket|பஸ்|ஆட்டோ|ரயில்/i,
  College: /xerox|print|book|\bpen\b|record|exam|college|stationery/i,
  Projects: /esp32|sensor|component|domain|hosting|hackathon|registration|\bpcb\b|\bwire/i,
  Subscriptions: /recharge|netflix|spotify|prime|subscription|\bjio\b|airtel|wifi/i,
  Fun: /movie|game|party|shopping|dress|cricket/i,
}
