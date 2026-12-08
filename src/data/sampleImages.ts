import { SampleImage } from '../types/editor';

export const SAMPLE_IMAGES: SampleImage[] = [
  {
    id: 'watch-macro',
    title: 'Chronograph Macro',
    subtitle: 'Product detail & metal tones',
    url: '/src/assets/images/sample_watch_macro_1796754315392.jpg',
    suggestedPrompts: [
      'Sharpen the dial numerals and hands',
      'Recolor the steel bezel to brushed bronze gold',
      'Blur the slate background outside the watch',
    ],
  },
  {
    id: 'cafe-interior',
    title: 'Sunlit Espresso Bar',
    subtitle: 'Architecture & depth of field',
    url: '/src/assets/images/sample_cafe_interior_1796754316034.jpg',
    suggestedPrompts: [
      'Remove the barista in the background',
      'Turn the ceramic mug matte sage green',
      'Add warm golden sunlight inside the mask',
    ],
  },
  {
    id: 'street-portrait',
    title: 'Blue Hour Portrait',
    subtitle: 'Fashion recolor & selective tone',
    url: '/src/assets/images/sample_street_portrait_1796754316408.jpg',
    suggestedPrompts: [
      'Change the camel trench coat to deep burgundy',
      'Make the street background black and white',
      'Brighten the face with soft warm light',
    ],
  },
];
