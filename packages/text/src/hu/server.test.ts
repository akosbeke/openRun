import { textFor } from '../text.js';
import type { Text } from '../text.js';

const { server } = textFor('hu');

type Grants = Parameters<Text['server']['account']['access']>[0];
const NOTHING: Grants = {
  plan: 'none',
  runs: 'none',
  fitness: 'none',
  profile: 'none',
  strength: 'none',
};
const USED = '2026-12-09T09:05:42.000Z';

it('signs in and out', () => {
  expect(server.signIn).toEqual({
    title: 'Bejelentkezés',
    action: 'Bejelentkezés',
    wrong: 'Hibás felhasználónév vagy jelszó.',
    tooManyTries: expect.any(Function) as unknown,
    disabled: 'Ez a fiók le van tiltva. Fordulj a szerver adminjához.',
  });
  expect(server.signIn.tooManyTries(15)).toBe(
    'Túl sok próbálkozás. Várj 15 percet, aztán próbáld újra.',
  );
  expect(server.signOut).toBe('Kijelentkezés');
});

it('labels the fields', () => {
  const { field } = server;
  expect(field.username).toBe('Felhasználónév');
  expect(field.usernameHint).toBe(
    'Ezzel jelentkezel be. Nem egyezhet meg egy másik futó felhasználónevével.',
  );
  expect(field.password).toBe('Jelszó');
  expect(field.currentPassword).toBe('Jelenlegi jelszó');
  expect(field.choosePassword(10)).toBe('Jelszó (legalább 10 karakter)');
  expect(field.newPassword(10)).toBe('Új jelszó (legalább 10 karakter)');
});

it.each([
  [{ code: 'noName' }, 'Válassz felhasználónevet.'],
  [{ code: 'nameTooLong', most: 64 }, 'A felhasználónév legfeljebb 64 karakter lehet.'],
  [{ code: 'nameCharacters' }, 'Betűket, számjegyeket és szóközöket használj.'],
  [{ code: 'nameTaken' }, 'Ez a felhasználónév már foglalt. Válassz másikat.'],
  [{ code: 'passwordTooShort', least: 10 }, 'A jelszó legalább 10 karakter legyen.'],
  [{ code: 'wrongPassword' }, 'Hibás jelszó.'],
  [{ code: 'wrongCurrentPassword' }, 'A jelenlegi jelszó hibás.'],
] as const)('says what is wrong with a name or a password: %o', (problem, said) => {
  expect(server.problem(problem)).toBe(said);
});

it('says why a page is not shown', () => {
  const { message } = server;
  expect(message.notFound).toEqual({
    title: 'Nem található',
    text: 'Ez a link nem működik: lehet, hogy már felhasználták, lejárt, vagy hibásan írták be.',
  });
  expect(message.refused).toEqual({
    title: 'Elutasított űrlap',
    text: 'Ez az űrlap egy másik webhelyről vagy egy régi oldalról érkezett. Lépj vissza, töltsd be újra az oldalt, és próbáld újra.',
  });
  expect(message.busy).toEqual({
    title: 'Túlterhelt szerver',
    text: 'A szerver most túlterhelt. Próbáld újra pár pillanat múlva.',
  });
  expect(message.tooManyTries(15)).toEqual({
    title: 'Túl sok próbálkozás',
    text: 'Várj 15 percet, aztán próbáld újra.',
  });
  expect(message.tooManyTries(1).text).toBe('Várj 1 percet, aztán próbáld újra.');
});

it('invites a runner', () => {
  expect(server.invite).toEqual({
    pageTitle: 'Csatlakozás',
    title: 'Csatlakozás ehhez a Plan Says Run-szerverhez',
    sub: 'Válassz felhasználónevet és jelszót.',
    action: 'Fiók létrehozása',
  });
});

it('sets a new password from a link', () => {
  const { newPassword } = server;
  expect(newPassword.title).toBe('Új jelszó');
  expect(newPassword.sub('Anna')).toBe('Válassz új jelszót ehhez a fiókhoz: Anna.');
  expect(newPassword.madeByAdmin).toBe(
    'Ezt a linket ennek a Plan Says Run-szervernek az adminja készítette.',
  );
  expect(newPassword.disconnects('Anna')).toBe(
    'Az új jelszó beállításakor minden eszközt és asszisztenst leválasztunk erről a fiókról: Anna. A fiók naptárlinkjét is töröljük.',
  );
  expect(newPassword.action).toBe('Jelszó beállítása');
});

it('connects a device', () => {
  const { connect } = server;
  expect(connect.pageTitle).toBe('Csatlakoztatás');
  expect(connect.action).toBe('Csatlakoztatás');
  expect(connect.device.title).toBe('Eszköz csatlakoztatása');
  expect(connect.device.asks('iPhone', 'Anna')).toBe(
    'A Plan Says Run app csatlakozni szeretne ehhez a fiókhoz: Anna. Az eszköz neve: „iPhone”. Az app olvasni és módosítani tudja majd az edzésadataidat ezen a szerveren.',
  );
  expect(connect.device.onlyIfYou).toBe(
    'Csak akkor csatlakoztasd, ha épp most te indítottad el a csatlakozást a Plan Says Run appban.',
  );
});

it('connects an assistant', () => {
  const { assistant } = server.connect;
  expect(assistant.title).toBe('Asszisztens csatlakoztatása');
  expect(assistant.asks('Claude')).toBe(
    'Ez az asszisztens olvasni és módosítani szeretné az edzésadataidat: „Claude”. A nevet az asszisztens adta meg, és nincs ellenőrizve.',
  );
  expect(assistant.unnamed).toBe('Névtelen asszisztens');
  expect(assistant.asksUnnamed).toBe(
    'Egy asszisztens olvasni és módosítani szeretné az edzésadataidat. Nevet nem adott meg.',
  );
  expect(assistant.goesBack('claude.ai')).toBe(
    'A csatlakoztatás után ide jutsz vissza: claude.ai.',
  );
  expect(assistant.mayUse).toBe('Mihez férhet hozzá?');
  expect(assistant.category).toEqual({
    plan: 'Terv',
    runs: 'Futások',
    fitness: 'Edzettség',
    profile: 'Profil',
    strength: 'Erősítés',
  });
  expect(assistant.accessOption).toEqual({
    none: 'Nincs hozzáférés',
    see: 'Megtekintés',
    change: 'Megtekintés és módosítás',
  });
});

it('says why nothing can be connected', () => {
  const { failed } = server.connect;
  expect(failed.title).toBe('Nem lehet csatlakozni');
  expect(failed.badLink).toEqual({
    app: 'Ez a csatlakozási link érvénytelen. Kezdd újra a csatlakozást az appban.',
    assistant: 'Ez a csatlakozási link érvénytelen. Kezdd újra a csatlakozást az asszisztensben.',
  });
  expect(failed.unknownAccess).toBe(
    'Az asszisztens olyan hozzáférést kér, amelyet ez a szerver nem kínál. Kezdd újra a csatlakozást az asszisztensben.',
  );
  expect(failed.tooManyAssistants(20)).toBe(
    'Már 20 asszisztens van csatlakoztatva. Előbb válassz le egyet a fiókod oldalán.',
  );
});

it('shows the account', () => {
  const { account } = server;
  expect(account.title).toBe('Fiók');
  expect(account.openApp).toBe('A Plan Says Run megnyitása');
  expect(account.admin).toBe('Adminisztráció');
  expect(account.notice).toEqual({
    password: 'Megváltozott a jelszavad. A többi böngészőből kijelentkeztettünk.',
    revoked: 'Az eszközt leválasztottuk.',
    assistant: 'Az asszisztenst leválasztottuk.',
    calendar: 'A naptárlink már nem működik.',
  });
  expect(account.devices).toBe('Eszközök');
  expect(account.noDevices).toBe('Nincs csatlakoztatott eszköz.');
  expect(account.assistants).toBe('Asszisztensek');
  expect(account.noAssistants).toBe('Nincs csatlakoztatott asszisztens.');
  expect(account.changePassword).toEqual({
    title: 'Jelszó módosítása',
    action: 'Jelszó módosítása',
  });
});

it('shows a device with its last use', () => {
  expect(server.account.device('iPhone', USED)).toBe(
    'iPhone, utoljára használva: 2026. dec. 9. 9:05 (UTC)',
  );
  expect(server.account.device('iPhone', null)).toBe('iPhone, még nem volt használva');
});

it('shows an assistant with what it may use', () => {
  const { access, assistant } = server.account;
  const grants: Grants = { ...NOTHING, plan: 'change', runs: 'see' };
  expect(access(grants)).toBe('Terv: megtekintés és módosítás · Futások: megtekintés');
  expect(access(NOTHING)).toBe('Semmihez nem fér hozzá');
  expect(assistant('Claude', grants, '2026-12-01T18:30:00.000Z', USED)).toBe(
    'Claude. Terv: megtekintés és módosítás · Futások: megtekintés. Csatlakoztatva: 2026. dec. 1. 18:30 (UTC), utoljára használva: 2026. dec. 9. 9:05 (UTC)',
  );
  expect(assistant('Claude', NOTHING, USED, null)).toBe(
    'Claude. Semmihez nem fér hozzá. Csatlakoztatva: 2026. dec. 9. 9:05 (UTC), még nem volt használva',
  );
});

it('offers a calendar link', () => {
  const { calendar } = server.account;
  expect(calendar).toEqual({
    title: 'Naptárlink',
    what: 'Egy linkkel a naptárappod is meg tudja mutatni az edzéseidet. A változások néha csak órák múlva jelennek meg benne, a Google Naptárban még később.',
    who: 'Aki ismeri a linket, láthatja az edzéseidet, és azt is, hogy mikor és mennyit futottál. A Google Naptár csak akkor működik, ha ez a szerver elérhető az internetről.',
    notBoth:
      'Ha az iPhone-appban be van kapcsolva a naptár, kapcsold ki, mielőtt linket használsz, különben minden edzést kétszer látsz.',
    make: 'Link létrehozása',
    replace: 'Link cseréje',
    remove: 'Link törlése',
    copy: 'Másolás',
    copied: 'Másolva',
    once: 'Iratkozz fel erre a címre a naptárappodban. Másold ki most, mert csak egyszer jelenik meg.',
    oldStops: 'Ha lecseréled vagy törlöd a linket, a régi azonnal érvényét veszti.',
    made: expect.any(Function) as unknown,
  });
  expect(calendar.made(USED)).toBe('Már van linked. Létrehozva: 2026. dec. 9. 9:05 (UTC).');
});

it('deletes the account', () => {
  expect(server.account.delete).toEqual({
    title: 'Fiók törlése',
    sub: 'Ezzel törlöd erről a szerverről az edzésadataidat az előzményeikkel együtt, valamint az eszközeidet, az asszisztenseidet és a naptárlinkedet.',
    action: 'Fiókom törlése',
    notAdmin: 'Az admin fiókját nem lehet törölni.',
    done: { title: 'Fiók törölve', text: 'A fiókodat és a hozzá tartozó edzésadatokat töröltük.' },
  });
});
