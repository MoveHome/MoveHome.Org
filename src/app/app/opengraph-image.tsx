import { ImageResponse } from 'next/og';

// Share preview for the swipe app. The site-wide OG image promotes the video
// walkthrough; links to app.movehome.org should show the app itself.
export const alt = 'MoveHome — swipe homes to rent, buy or stay, direct from agencies';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const FEEDS = ['Rent', 'Buy', 'Stay'];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: 'linear-gradient(135deg, #0A0F0D 0%, #0f2a20 100%)',
          color: '#f4f4f5',
          fontFamily: 'sans-serif'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 40, fontWeight: 700 }}>
          MoveHome<span style={{ color: '#10b981' }}>.org</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.05 }}>Swipe your next home.</div>
          <div style={{ marginTop: 20, fontSize: 34, color: '#a1a1aa' }}>
            Listed free and direct by verified agencies. No portal fees.
          </div>
          <div style={{ display: 'flex', marginTop: 36 }}>
            {FEEDS.map((f) => (
              <div
                key={f}
                style={{
                  marginRight: 16,
                  padding: '10px 28px',
                  borderRadius: 999,
                  border: '2px solid #10b981',
                  color: '#10b981',
                  fontSize: 28,
                  fontWeight: 700
                }}
              >
                {f}
              </div>
            ))}
          </div>
        </div>

        <div style={{ fontSize: 28, color: '#71717a' }}>app.movehome.org</div>
      </div>
    ),
    size
  );
}
