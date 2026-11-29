# Patitas

A puppy game for your phone. Adopt up to two puppies, pet them, throw the ball and teach them tricks. The 3D puppies are made entirely from code with three.js. It installs as a PWA, works offline and everything stays on your device.

**Play it:** https://endika.github.io/patitas/

## Develop

```sh
npm ci
npm run dev          # dev server
npm run format:check # check formatting
npm run lint         # eslint, no warnings allowed
npm run type:check   # types of the app and the tests
npm run test:run     # tests
npm run build        # production build
npm run icons        # regenerate the PNG icons from public/favicon.svg
```

## Performance

Target: 50 fps or more with 2 puppies on a phone.

To measure, open the app with `?fps` in the URL (for example `https://endika.github.io/patitas/?fps`): the room shows the fps in a corner, updated twice a second.

Quality per device (`pickQuality`):

| Device           | Fur (`shells`) | Max `dpr` | Shadow |
| ---------------- | -------------- | --------- | ------ |
| Desktop          | 24             | 2         | 2048   |
| Touch, 1 puppy   | 16             | 1.6       | 2048   |
| Touch, 2 puppies | 12             | 1.5       | 1024   |

`?dpr=`, `?shells=` and `?shadows=0` in the URL override these values, to find out on a real device which part the GPU can't keep up with.

## License

[MIT](LICENSE)
