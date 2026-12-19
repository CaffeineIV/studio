// Everyday numbers for a person of a given sex and age: typical height, build, breathing and hair greying.
// Heights and BMI are rounded 50th-centile values (CDC growth charts; adults: CDC averages for height,
// mid-healthy BMI). Breathing ranges follow the usual paediatric life-support table (PALS).
const CURVE = {
  age: [1, 2, 3, 5, 7, 10, 12, 13, 14, 15, 16, 18, 25, 60, 90],
  cm: { m: [76, 87, 95, 109, 122, 139, 149, 156, 164, 170, 173, 176, 176, 174, 168], f: [74, 86, 94, 108, 121, 138, 151, 157, 160, 162, 163, 163, 163, 160, 154] },
  bmi: { m: [17.2, 16.6, 16, 15.4, 15.5, 16.6, 17.8, 18.5, 19.2, 19.8, 20.5, 21.8, 23, 24.5, 23.5], f: [16.8, 16.4, 15.8, 15.2, 15.5, 16.9, 18.1, 18.7, 19.4, 20, 20.5, 21.2, 22, 24, 23] },
};
export const along = (xs, ys, x) => {
  let i = 1; while (i < xs.length - 1 && x > xs[i]) i++;
  const t = Math.min(1, Math.max(0, (x - xs[i - 1]) / (xs[i] - xs[i - 1])));
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
};
export const usual = (sex, age) => ({ cm: along(CURVE.age, CURVE.cm[sex], age), bmi: along(CURVE.age, CURVE.bmi[sex], age) });
export const breaths = (age) => (age < 1 ? [30, 53] : age < 3 ? [22, 37] : age < 6 ? [20, 28] : age < 12 ? [18, 25] : [12, 20]);
export const grey = (age) => along([38, 55, 75, 90], [0, 0.3, 0.85, 1], age);
/** Does a choice suit this person? `sex` and `from` (lowest age) are written in the lists themselves; without them it suits everyone. */
export const fits = (choice, { sex, age }) => (!choice.sex || choice.sex === sex) && age >= (choice.from || 0);
/** The same choice if it suits, or else the usual one. */
export const suited = (list, name, who, usual) => (list[name] && fits(list[name], who) ? name : usual);
/** BMI bands only mean something from 18 up; children are judged against their age. */
export const band = (age, bmi) => {
  if (age >= 18) return bmi < 18.5 ? 'underweight' : bmi < 25 ? 'healthy' : bmi < 30 ? 'overweight' : 'obese';
  return '';
};
