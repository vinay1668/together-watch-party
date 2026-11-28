// Storage runs in the extension worker: Brave can deny IndexedDB to embedded
// third-party frames even though extension storage and media remain available.
async function request(type,asset){
 const result=await chrome.runtime.sendMessage({target:'library',type,asset});
 if(result?.error)throw new Error(result.error);
 return result?.value;
}
export const assets=()=>request('list');
export const saveAsset=asset=>request('save',asset);
export const removeAsset=id=>request('remove',id);
export function fileData(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});}
