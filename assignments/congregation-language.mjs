export const languageType = 'congregation-language';
export const languageOptions = ['English', 'Spanish', 'Amharic', 'Russian', 'American Sign Language', 'Chinese (Mandarin)', 'Portuguese (Brazil)', "Karen (S'gaw)", 'Other', 'Unconfirmed'];

export function directoryLanguage(congregation) {
  if (congregation.language) return congregation.language;
  const namedLanguage = congregation.name.match(/\b(Amharic|Russian|Spanish|English)\b/i)?.[1];
  return namedLanguage ? namedLanguage[0].toUpperCase() + namedLanguage.slice(1).toLowerCase() : 'Unconfirmed';
}

export function effectiveLanguage(congregation, profile) {
  return languageOptions.includes(profile?.language) ? profile.language : directoryLanguage(congregation);
}

export function showLanguage(container, congregation, { editable, save, notify }) {
  const label = document.createElement('label');
  label.textContent = 'Language';
  container.append(label);
  if (!editable) {
    label.textContent = 'Language · ' + congregation.language;
    return;
  }
  const select = document.createElement('select');
  select.id = 'selectedCongregationLanguage';
  label.htmlFor = select.id;
  for (const language of new Set([...languageOptions, congregation.language])) {
    const option = document.createElement('option');
    option.value = language;
    option.textContent = language;
    select.append(option);
  }
  const original = congregation.language;
  select.value = original;
  container.append(select);
  select.addEventListener('change', async () => {
    const choice = select.value;
    select.disabled = true;
    try {
      await save(congregation.id, choice, original);
      notify(congregation.name + ' language saved as ' + choice + '.');
    } catch (error) {
      select.value = original;
      notify(error.message, true);
    } finally {
      select.disabled = false;
    }
  });
}
