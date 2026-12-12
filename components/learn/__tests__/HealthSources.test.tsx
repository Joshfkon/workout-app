import { fireEvent, render, screen } from '@testing-library/react';
import { HealthSources, sources, type HealthTopic } from '../HealthSources';

test('citations are directly accessible and use distinct HTTPS links', () => {
  render(<HealthSources topics={Object.keys(sources) as HealthTopic[]} />);
  fireEvent.click(screen.getByText('Sources and methods'));
  const links = screen.getAllByRole('link').map(a => a.getAttribute('href')!);
  expect(links.length).toBeGreaterThanOrEqual(17);
  expect(new Set(links).size).toBe(links.length);
  for (const href of links) expect(new URL(href).protocol).toBe('https:');
});
