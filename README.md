# 📊 Rockview

**Rockview** is a Church Attendance Report Aggregation Web Application built for **House on The Rock** to monitor and manage weekly attendance for events and services at **CITH (Church in the House)** centers.

This platform enables seamless reporting and approval workflows across multiple church leadership levels — from **CITH Centers** up to **District Pastors** — ensuring accuracy, accountability, and clarity in weekly attendance data.

---

## 🚀 Features

- ✅ **CITH Center Reports**: Submit attendance for weekly events and services.
- 🔄 **Approval Workflow**: Reports pass through Area Supervisor ➡️ Zonal Supervisor ➡️ District Pastor.
- 🔍 **Review & Feedback**: Supervisors can **approve** or **reject** reports with reasons.
- 🧾 **Historical Records**: Keep track of weekly attendance over time.
- 🔐 **Role-based Access**: Access permissions tailored to your church position.
- 📈 **Analytics Dashboard** *(Coming Soon)*: Get insights across zones, districts, and more.

---

## 🏛️ Leadership Hierarchy & Workflow

1. **CITH Center Admins**
   - Submit weekly attendance reports for all services/events.
2. **Area Supervisors**
   - Review, approve, or reject submitted reports.
3. **Zonal Supervisors**
   - Review reports approved by Area Supervisors.
4. **District Pastors**
   - Final review and archiving of approved reports.

Each level ensures data integrity before passing it up the chain.

---

## 🧰 Tech Stack

One codebase, no server to run:

- **React 18 + TypeScript + Vite** – the app
- **Material UI** – components
- **Supabase** – Postgres database, authentication and row level security (replaces the old Express/MongoDB backend)

---

## 🧪 Local Setup

### Prerequisites

- Node.js v18+
- A [Supabase](https://supabase.com) project (free tier is fine)

### 1. Create the database

In the Supabase SQL editor run, in order:

1. `supabase/migrations/20260101000000_init.sql` – tables, security policies, triggers and functions
2. `supabase/seed.sql` – optional starter districts

(Or use the Supabase CLI: `supabase link` then `supabase db push`.)

In **Authentication → Providers → Email**, turn off *Confirm email* so new users can sign in right after registering.

### 2. Configure and run

```bash
npm install
cp .env.example .env        # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                 # http://localhost:3000
```

### 3. Create the first admin

Register through the app (any role), then promote that account in the SQL editor:

```sql
update public.profiles
set role = 'admin', district_id = null, area_supervisor_id = null,
    zonal_supervisor_id = null, cith_centre_id = null
where email = 'you@example.com';
```

Admins cannot be created through public sign-up.

## 🔐 User Roles
Role	Permissions
CITH Admin	Submit weekly attendance report
Area Supervisor	View & Approve/Reject CITH reports
Zonal Supervisor	View reports approved by Area Supervisor
District Pastor	Final approval & archive reports

## 📂 Folder Structure
```
rockview/
├── src/
│   ├── components/        # UI (auth, dashboards, reports, admin, chat)
│   ├── context/           # Auth + theme providers
│   ├── lib/supabase.ts    # Supabase client
│   └── services/          # api.ts routes UI calls to Supabase (see services/routes)
├── supabase/
│   ├── migrations/        # schema, RLS policies, triggers, RPC functions
│   └── seed.sql
├── public/
└── .env.example
```

## 🔒 How access control works

There is no API server. Every rule that used to live in Express middleware is enforced by Postgres:

- **Row level security** limits which reports each role can read (centre → area → zone → district → admin).
- **`approve_report` / `reject_report`** functions enforce the approval chain and who may act at each step.
- **Triggers** create notifications and enforce position limits (one pastor per district, two leaders per centre).
- The browser only ever holds the public anon key.

## 🌐 Deployment

Deploy the static build anywhere (Vercel config included):

```bash
npm run build     # outputs dist/
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your host's environment variables.

## ✝️ Purpose & Impact
Rockview helps foster accountability and transparency within the House on The Rock leadership ecosystem. It supports growth tracking, pastoral oversight, and ensures CITH centers are active and healthy — spiritually and structurally.

## 🤝 Contributions
This project is currently maintained by Brendan Mebuge Kamsiyochukwu, but contributions are welcome if you'd like to collaborate or expand the features for broader church use!

## 📧 Contact
For suggestions, issues, or collaboration:

📬 Email: brendanmebson@gmail.com

## 🙏 Acknowledgements
To House on The Rock and all the amazing leaders serving diligently across CITHs.
This tool was created to support your commitment to building strong spiritual communities!

Built with love, purpose, and TypeScript. ✨
