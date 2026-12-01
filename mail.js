import nodemailer from 'nodemailer';
export function configuredMailer(env=process.env){
 if(!env.SMTP_HOST||!env.MAIL_FROM) return null;
 const port=Number(env.SMTP_PORT||465);
 const transport=nodemailer.createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,...(env.SMTP_USER?{auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}}:{})});
 return ({to,subject,text})=>transport.sendMail({from:env.MAIL_FROM,to:[{address:to}],subject,text,disableFileAccess:true,disableUrlAccess:true});
}
