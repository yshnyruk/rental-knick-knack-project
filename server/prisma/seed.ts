/**
 * Demo data taken from the design (customer and owner screens). Safe to re-run: it wipes the catalog first.
 * Photos are left empty; the UI shows the design's placeholder photography until the owner uploads real ones.
 */
import { PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';

const uah = (n: number) => n * 100;

export async function seed(prisma: PrismaClient) {
  await prisma.$transaction([
    prisma.changeLog.deleteMany(),
    prisma.message.deleteMany(),
    prisma.mockParcel.deleteMany(),
    prisma.refund.deleteMany(),
    prisma.returnLine.deleteMany(),
    prisma.returnRequest.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.costumeDayLock.deleteMany(),
    prisma.bookingCostume.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.orderLine.deleteMany(),
    prisma.order.deleteMany(),
    prisma.photo.deleteMany(),
    prisma.costume.deleteMany(),
    prisma.item.deleteMany(),
    prisma.category.deleteMany(),
    prisma.session.deleteMany(),
    prisma.otpCode.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.settings.deleteMany(),
  ]);

  await prisma.settings.create({
    data: {
      id: 1,
      shopName: 'НАЗВА',
      costumePrice: uah(900),
      bookingFee: uah(150),
      deposit: uah(1000),
      pickupTime: '15:00',
      returnTime: '11:00',
      pickupAddress: 'вул. Прикладна, 1, Київ',
      contactPhone: '+380500000000',
      contactViber: '+380500000000',
      contactTelegram: 'nazva',
      contactWhatsapp: '+380500000000',
      contactEmail: 'hello@nazva.example',
    },
  });

  const cat = async (set: 'COSTUME' | 'ITEM', names: string[]) => {
    const out: Record<string, string> = {};
    for (const [i, name] of names.entries()) out[name] = (await prisma.category.create({ data: { set, name, sortOrder: i } })).id;
    return out;
  };
  const cc = await cat('COSTUME', ['Дівчатка', 'Хлопчики', 'Тварини', 'Принцеси']);
  const ic = await cat('ITEM', ['Свічки', 'Кераміка', "В'язаний декор"]);

  const costumes: [string, string, number, number, number, number, string[], string[], 'SHOWN' | 'HIDDEN'][] = [
    ['Сніжна фея', 'Пишна біла сукня з кількох шарів фатину, легкі крила з блискітками та чарівна паличка зі сніжинкою. Тепла підкладка, застібка на спині.', 3, 6, 98, 116, ['Сукня з фатину', 'Крила', 'Чарівна паличка'], ['Дівчатка', 'Принцеси'], 'SHOWN'],
    ['Лісовий олень', "М'який комбінезон кольору кави з молоком, ріжки на обручі та пухнастий хвостик.", 4, 7, 104, 122, ['Комбінезон', 'Ріжки', 'Хвостик'], ['Хлопчики', 'Тварини'], 'SHOWN'],
    ['Ельф', 'Зелена куртка з дзвіночками, ковпак і широкий пояс із пряжкою.', 5, 8, 110, 128, ['Куртка', 'Ковпак', 'Пояс'], ['Хлопчики'], 'SHOWN'],
    ['Зимовий лицар', 'Срібний плащ, туніка з гербом, легкий шолом і щит.', 6, 9, 110, 128, ['Плащ', 'Туніка', 'Шолом', 'Щит'], ['Хлопчики'], 'SHOWN'],
    ['Сніговичок', 'Білий утеплений комбінезон, смугастий шарф і шапка з помпоном.', 2, 4, 86, 104, ['Комбінезон', 'Шарф', 'Шапка'], ['Хлопчики', 'Дівчатка'], 'SHOWN'],
    ['Зимова сова', "Накидка з м'якого пір'я та маска з великими очима.", 4, 6, 104, 116, ["Накидка з пір'ям", 'Маска'], ['Тварини', 'Дівчатка'], 'SHOWN'],
    ['Зоряний чарівник', 'Темно-синя мантія із зірками, капелюх і посох.', 5, 8, 110, 128, ['Мантія', 'Капелюх', 'Посох'], ['Хлопчики'], 'HIDDEN'],
  ];
  for (const [name, description, ageMin, ageMax, heightMin, heightMax, pieces, cats, status] of costumes) {
    await prisma.costume.create({
      data: {
        name,
        description,
        ageMin,
        ageMax,
        heightMin,
        heightMax,
        status,
        pieces: { create: pieces.map((p, i) => ({ name: p, sortOrder: i })) },
        categories: { create: cats.map((c) => ({ categoryId: cc[c] })) },
      },
    });
  }

  const items: [string, string, number, string | null, number, boolean, number, string[], 'SHOWN' | 'HIDDEN'][] = [
    ['Свічки «Хвоя»', 'Набір із трьох соєвих свічок з ароматом хвої, ручна робота.', 420, 'набір', 300, true, 5, ['Свічки'], 'SHOWN'],
    ['Чашка «Сніжинка»', 'Керамічна чашка 300 мл зі сніжинкою, ручний розпис.', 350, null, 400, false, 2, ['Кераміка'], 'SHOWN'],
    ["В'язана зірка", "Ялинкова прикраса, в'язана гачком, 12 см.", 190, null, 100, true, 0, ["В'язаний декор"], 'SHOWN'],
    ['Керамічний ангел', 'Підвіска-ангел з білої глини, 9 см.', 280, null, 200, true, 4, ['Кераміка'], 'SHOWN'],
    ['Свічник «Хатка»', 'Керамічний свічник-хатка під чайну свічку.', 310, null, 350, true, 3, ['Кераміка', 'Свічки'], 'SHOWN'],
    ['Ялинкові кульки', "Набір із шести в'язаних кульок.", 240, 'набір', 150, true, 6, ["В'язаний декор"], 'SHOWN'],
    ['Великодні писанки', 'Дерев\'яні писанки з ручним розписом, набір із трьох.', 260, 'набір', 200, true, 6, ["В'язаний декор"], 'HIDDEN'],
  ];
  for (const [name, description, price, unit, weightGrams, returnable, stock, cats, status] of items) {
    await prisma.item.create({
      data: {
        name,
        description,
        price: uah(price),
        unit,
        weightGrams,
        returnable,
        stock,
        status,
        categories: { create: cats.map((c) => ({ categoryId: ic[c] })) },
      },
    });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const prisma = new PrismaClient();
  seed(prisma)
    .then(() => console.log('Seeded: settings, 7 categories, 7 costumes, 7 knick-knacks'))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
