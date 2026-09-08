import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';

dotenv.config();

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter } as any);

async function main() {
  console.log('Seeding database...');

  const adminPassword = await bcrypt.hash('Admin@123456', 12);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@zenvira.com' },
    update: {},
    create: {
      email: 'admin@zenvira.com',
      password: adminPassword,
      firstName: 'Zenvira',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  console.log('Admin created:', admin.email);

  const superAdminPassword = await bcrypt.hash('SuperAdmin@123456', 12);
  const superAdmin = await prisma.user.upsert({
    where: { email: 'superadmin@zenvira.com' },
    update: {},
    create: {
      email: 'superadmin@zenvira.com',
      password: superAdminPassword,
      firstName: 'Zenvira',
      lastName: 'Super Admin',
      role: 'SUPER_ADMIN',
      emailVerified: true,
    },
  });
  console.log('Super admin created:', superAdmin.email);

  const rooms = [
    {
      roomNumber: '101',
      name: 'Classic Standard Room',
      type: 'STANDARD' as const,
      description: 'A comfortable and elegantly appointed room perfect for the solo or couple traveler.',
      pricePerNight: 45000,
      capacity: 2,
      floor: 1,
      images: ['https://images.unsplash.com/photo-1631049307264-da0ec9d70304?w=800&q=80'],
      amenities: ['Free WiFi', 'Air Conditioning', 'Room Service', 'TV', 'Safe'],
    },
    {
      roomNumber: '201',
      name: 'Deluxe Pool View',
      type: 'DELUXE' as const,
      description: 'Elevated comfort with premium furnishings and a stunning pool view.',
      pricePerNight: 80000,
      capacity: 2,
      floor: 2,
      images: ['https://images.unsplash.com/photo-1618773928121-c32242e63f39?w=800&q=80'],
      amenities: ['Free WiFi', 'Air Conditioning', 'Mini Bar', 'Lounge Access', 'Bathrobe', 'Safe'],
    },
    {
      roomNumber: '301',
      name: 'Executive Suite',
      type: 'SUITE' as const,
      description: 'A sanctuary of space and sophistication with a separate living area and jacuzzi.',
      pricePerNight: 150000,
      capacity: 3,
      floor: 3,
      images: ['https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=800&q=80'],
      amenities: ['Free WiFi', 'Air Conditioning', 'Jacuzzi', 'Butler Service', 'Mini Bar', 'Bathrobe', 'Living Room'],
    },
    {
      roomNumber: '401',
      name: 'Presidential Suite',
      type: 'PRESIDENTIAL' as const,
      description: 'The pinnacle of luxury. A private residence within the hotel with every indulgence.',
      pricePerNight: 350000,
      capacity: 4,
      floor: 4,
      images: ['https://images.unsplash.com/photo-1602872030490-4a484a7b3ba6?w=800&q=80'],
      amenities: ['Free WiFi', 'Private Pool', 'Personal Chef', 'Limo Service', 'Butler Service', 'Jacuzzi', 'Home Theater', 'Dining Room'],
    },
    {
      roomNumber: '102',
      name: 'Standard City View',
      type: 'STANDARD' as const,
      description: 'Overlooks the vibrant Lagos cityscape. Modern furnishings, great value.',
      pricePerNight: 48000,
      capacity: 2,
      floor: 1,
      images: ['https://images.unsplash.com/photo-1631049307264-da0ec9d70304?w=800&q=80'],
      amenities: ['Free WiFi', 'Air Conditioning', 'Room Service', 'TV'],
    },
    {
      roomNumber: '202',
      name: 'Deluxe Garden Suite',
      type: 'DELUXE' as const,
      description: 'Opens onto a private garden terrace. Perfect for a romantic getaway.',
      pricePerNight: 90000,
      capacity: 2,
      floor: 2,
      images: ['https://images.unsplash.com/photo-1618773928121-c32242e63f39?w=800&q=80'],
      amenities: ['Free WiFi', 'Air Conditioning', 'Private Terrace', 'Mini Bar', 'Bathrobe'],
    },
  ];

  for (const room of rooms) {
    await prisma.room.upsert({
      where: { roomNumber: room.roomNumber },
      update: {},
      create: room,
    });
  }

  console.log(`Seeded ${rooms.length} rooms`);
  console.log('\nAdmin credentials:');
  console.log('  Email: admin@zenvira.com');
  console.log('  Password: Admin@123456');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
