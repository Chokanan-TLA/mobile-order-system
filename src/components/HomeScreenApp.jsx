// Lets a staff page ('kitchen' or 'admin') be put on the home screen of a phone
// or tablet, where it opens like an app: public/<name>.webmanifest says how.
// React moves these links to the <head> of the page.
export default function HomeScreenApp({ name }) {
  return (
    <>
      <link rel="manifest" href={`/${name}.webmanifest`} />
      <link rel="apple-touch-icon" href={`/icons/${name}-180.png`} />
    </>
  );
}
