// Keep the stored planning role and assignment IDs intact. Use these labels for display only.
export function isVolunteer(person){
  return person?.reserve===true || person?.planningRole==='volunteer-only' || person?.role==='Backup';
}

export function volunteerName(person,fallback=''){
  return (person?.name || fallback)+(isVolunteer(person)?' (Volunteer-only)':'');
}

export function volunteerRole(person){
  return isVolunteer(person)?'Volunteer-only':person?.role;
}

// Count each role in each group, even for pending attendance or unapproved sites.
// A shared address is not a congregation identifier.
export function assignmentCheck(plan,byId){
  const counts=new Map(),volunteers=new Set();
  let missing=0;
  for(const slot of plan?.slots||[]){
    for(const id of [slot.congregationId,...(slot.support||[]).map(h=>h.id)]){
      const c=byId.get(id);
      if(!c)missing++;
      const key=c?.number?'number:'+c.number:'id:'+id;
      counts.set(key,(counts.get(key)||0)+1);
      if(isVolunteer(c))volunteers.add(key);
    }
  }
  if(!counts.size)return 'No congregations assigned';
  const repeated=[...counts.values()].filter(n=>n>1).length;
  const result=repeated?(repeated===1?'1 congregation repeats':repeated+' congregations repeat'):
    missing?'Check missing roster entries':'No repeats';
  return result+' · '+counts.size+(counts.size===1?' congregation':' congregations')+' · '+volunteers.size+' volunteer-only';
}
