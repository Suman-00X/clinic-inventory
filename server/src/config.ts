import 'dotenv/config';

const env = process.env;

export const config = {
  databaseUrl: env.DATABASE_URL || 'postgres://localhost:5432/clinic_inventory',
  port: Number(env.PORT) || 4100,
  timezone: env.TIMEZONE || 'Asia/Kolkata',
  cookieSecure: env.COOKIE_SECURE === 'true',
  admin: {
    username: (env.ADMIN_USERNAME || 'admin').toLowerCase(),
    password: env.ADMIN_PASSWORD || '',
    name: env.ADMIN_NAME || 'Administrator',
  },
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: env.CLOUDINARY_API_KEY || '',
    apiSecret: env.CLOUDINARY_API_SECRET || '',
    folder: env.CLOUDINARY_FOLDER || 'clinic-inventory',
  },
};
