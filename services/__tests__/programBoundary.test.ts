import { sessionsSinceProgramStart } from '../shared/programBoundary';

describe('sessionsSinceProgramStart', () => {
  const start = '2026-06-20';
  it('counts every session from the start when membership is unknown', () => {
    expect(sessionsSinceProgramStart([{ sessionDate: '2026-06-19' }, { sessionDate: '2026-06-20' }, { sessionDate: '2026-06-22' }], start)).toBe(2);
  });
  it("counts only the program's own sessions when membership is known", () => {
    expect(
      sessionsSinceProgramStart(
        [
          { sessionDate: '2026-06-19', fromProgram: false },
          { sessionDate: '2026-06-21', fromProgram: false },
          { sessionDate: '2026-06-22', fromProgram: true },
        ],
        start
      )
    ).toBe(1);
  });
});
