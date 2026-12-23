import './globals.css';

export const metadata = {
  title: 'ماشین‌یاب دیوار',
  description: 'آگهی‌های خودرو با قیمت خوب در دیوار تهران',
};

export default function RootLayout({ children }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <header className="top">
          <a href="/" className="brand">ماشین‌یاب <span>دیوار</span></a>
          <nav>
            <a href="/">فرصت‌ها</a>
            <a href="/watches">مدل‌ها</a>
            <a href="/users">کاربران</a>
            <a href="/feedback">بازخورد</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
