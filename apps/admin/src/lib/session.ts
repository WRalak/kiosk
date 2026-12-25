/** The one cookie that says who is signed in. The `__Host-` name makes browsers refuse it from any other host. */
export const sessionCookie = (kioskEnv: string) => {
  const dev = kioskEnv === 'development';
  return {
    name: dev ? 'kiosk_admin' : '__Host-kiosk_admin',
    options: { httpOnly: true, secure: !dev, sameSite: 'strict' as const, path: '/' },
  };
};
