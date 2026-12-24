export const PARTICIPATION_TYPE='congregation-participation';
export function participationPayload(c,{date,count,arrival=''}){
 if(!c?.id||!/^[-\w]{1,120}$/.test(c.id))throw Error('Choose a congregation.');
 if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw Error('Choose a valid participation date.');
 if(String(count).trim()===''||!Number.isInteger(Number(count))||Number(count)<0||Number(count)>10000)throw Error('Enter an expected count from 0 to 10,000.');
 if(arrival&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(arrival))throw Error('Choose a valid arrival time.');
 return {recordType:PARTICIPATION_TYPE,congregationId:c.id,congregationName:c.name,date,count:Number(count),arrival};
}
export const participationId=(id,date)=>'congregation-participation-'+String(id).toLowerCase()+'-'+date;
export function assignmentResetRecords(records){
 const valid=records.filter(r=>r.data?.recordType==='congregation-assignment');
 if(valid.length!==records.length)throw Error('Reset contains a record that is not an assignment.');
 if(valid.length>400)throw Error('More than 400 assignment records found. Split the reset into smaller groups.');
 return valid;
}
