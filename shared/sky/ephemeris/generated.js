// GENERATED from Astral 3.2 (Apache-2.0) and the WeatherStrip authors' eclipse calculation.
// Copyright 2009-2021 Simon Kennedy; the WeatherStrip authors. See NOTICE.txt.
// SPDX-License-Identifier: GPL-3.0-or-later
// Original function source sha256:4e4e9efd869732d39c2d341ba843ee59aada61d6cd2ff361089d156d5217ac5a
import * as py from "../python.js";
import {julianDay, lunarCircumstance} from "./time.js";
const math=py.math, {sin,cos,asin,acos,atan2,sqrt,radians,degrees,tan,pi}=math;
const pow=Math.pow,julianday=julianDay,LunarEclipse=lunarCircumstance;
const _jde_to_utc=jde=>(jde-2440587.5)*86400000-69200;
const AstralBodyPosition=(right_ascension,declination,distance)=>({right_ascension,declination,distance});
const _NODE_REJECT=0.36;
export function geom_mean_long_sun(juliancentury){
let l0;

l0=(280.46646+(juliancentury*(36000.76983+(0.0003032*juliancentury))));
return py.mod(l0,360.0);
}
export function geom_mean_anomaly_sun(juliancentury){


return (357.52911+(juliancentury*(35999.05029-(0.0001537*juliancentury))));
}
export function eccentric_location_earth_orbit(juliancentury){


return (0.016708634-(juliancentury*(4.2037e-05+(1.267e-07*juliancentury))));
}
export function sun_eq_of_center(juliancentury){
let c,m,mrad,sin2m,sin3m,sinm;

m=geom_mean_anomaly_sun(juliancentury);
mrad=radians(m);
sinm=sin(mrad);
sin2m=sin(py.add(mrad,mrad));
sin3m=sin(py.add(py.add(mrad,mrad),mrad));
c=py.add(py.add(py.mul(sinm,(1.914602-(juliancentury*(0.004817+(1.4e-05*juliancentury))))),py.mul(sin2m,(0.019993-(0.000101*juliancentury)))),py.mul(sin3m,0.000289));
return c;
}
export function sun_true_long(juliancentury){
let c,l0;

l0=geom_mean_long_sun(juliancentury);
c=sun_eq_of_center(juliancentury);
return py.add(l0,c);
}
export function sun_apparent_long(juliancentury){
let omega,true_long;
true_long=sun_true_long(juliancentury);
omega=(125.04-(1934.136*juliancentury));
return ((true_long-0.00569)-py.mul(0.00478,sin(radians(omega))));
}
export function mean_obliquity_of_ecliptic(juliancentury){
let seconds;
seconds=(21.448-(juliancentury*(46.815+(juliancentury*(0.00059-(juliancentury*0.001813))))));
return (23.0+((26.0+(seconds/60.0))/60.0));
}
export function obliquity_correction(juliancentury){
let e0,omega;
e0=mean_obliquity_of_ecliptic(juliancentury);
omega=(125.04-(1934.136*juliancentury));
return py.add(e0,py.mul(0.00256,cos(radians(omega))));
}
export function sun_declination(juliancentury){
let e,lambd,sint;

e=obliquity_correction(juliancentury);
lambd=sun_apparent_long(juliancentury);
sint=py.mul(sin(radians(e)),sin(radians(lambd)));
return degrees(asin(sint));
}
export function var_y(juliancentury){
let epsilon,y;
epsilon=obliquity_correction(juliancentury);
y=tan((radians(epsilon)/2.0));
return py.mul(y,y);
}
export function eq_of_time(juliancentury){
let Etime,cos2l0,e,l0,m,sin2l0,sin2m,sin4l0,sinm,y;
l0=geom_mean_long_sun(juliancentury);
e=eccentric_location_earth_orbit(juliancentury);
m=geom_mean_anomaly_sun(juliancentury);
y=var_y(juliancentury);
sin2l0=sin(py.mul(2.0,radians(l0)));
sinm=sin(radians(m));
cos2l0=cos(py.mul(2.0,radians(l0)));
sin4l0=sin(py.mul(4.0,radians(l0)));
sin2m=sin(py.mul(2.0,radians(m)));
Etime=((((py.mul(y,sin2l0)-py.mul(py.mul(2.0,e),sinm))+py.mul(py.mul(py.mul(py.mul(4.0,e),y),sinm),cos2l0))-py.mul(py.mul(py.mul(0.5,y),y),sin4l0))-py.mul(py.mul(py.mul(1.25,e),e),sin2m));
return py.mul(degrees(Etime),4.0);
}
export function _phase_asfloat(date){
let d,dt,elong,jd,m,m1,moon,t,t2,t3;
jd=julianday(date);
dt=(pow((jd-2382148),2)/(41048480*86400));
t=(((jd+dt)-2451545.0)/36525);
t2=pow(t,2);
t3=pow(t,3);
d=(((297.85+(445267.1115*t))-py.mul(0.00163,t2))+(t3/545868));
d=radians(py.mod(d,360.0));
m=(357.53+(35999.0503*t));
m=radians(py.mod(m,360.0));
m1=(((134.96+(477198.8676*t))+py.mul(0.008997,t2))+(t3/69699));
m1=radians(py.mod(m1,360.0));
elong=py.add(degrees(d),py.mul(6.29,sin(m1)));
elong=(elong-py.mul(2.1,sin(m)));
elong=(elong+py.mul(1.27,sin(((2*d)-m1))));
elong=(elong+py.mul(0.66,sin((2*d))));
elong=py.mod(elong,360.0);
elong=py.int(elong);
moon=(((elong+6.43)/360)*28);
return moon;
}
export function moon_mean_longitude(jd2000){
let _mean_longitude;
_mean_longitude=(0.606434+(0.03660110129*jd2000));
_mean_longitude=(_mean_longitude-py.int(_mean_longitude));
return _mean_longitude;
}
export function moon_mean_anomoly(jd2000){
let _mean_anomoly;
_mean_anomoly=(0.374897+(0.03629164709*jd2000));
_mean_anomoly=(_mean_anomoly-py.int(_mean_anomoly));
return _mean_anomoly;
}
export function moon_argument_of_latitude(jd2000){
let _argument_of_latitude;
_argument_of_latitude=(0.259091+(0.0367481952*jd2000));
_argument_of_latitude=(_argument_of_latitude-py.int(_argument_of_latitude));
return _argument_of_latitude;
}
export function moon_mean_elongation_from_sun(jd2000){
let _mean_elongation_from_sun;
_mean_elongation_from_sun=(0.827362+(0.03386319198*jd2000));
_mean_elongation_from_sun=(_mean_elongation_from_sun-py.int(_mean_elongation_from_sun));
return _mean_elongation_from_sun;
}
export function longitude_lunar_ascending_node(jd2000){
let _longitude_lunar_ascending_node;
_longitude_lunar_ascending_node=(moon_mean_longitude(jd2000)-moon_argument_of_latitude(jd2000));
return _longitude_lunar_ascending_node;
}
export function sun_mean_longitude(jd2000){
let _sun_mean_longitude;
_sun_mean_longitude=(0.779072+(0.00273790931*jd2000));
_sun_mean_longitude=(_sun_mean_longitude-py.int(_sun_mean_longitude));
return _sun_mean_longitude;
}
export function sun_mean_anomoly(jd2000){
let _sun_mean_anomoly;
_sun_mean_anomoly=(0.993126+(0.0027377785*jd2000));
_sun_mean_anomoly=(_sun_mean_anomoly-py.int(_sun_mean_anomoly));
return _sun_mean_anomoly;
}
export function venus_mean_longitude(jd2000){
let _venus_mean_longitude;
_venus_mean_longitude=(0.505498+(0.00445046867*jd2000));
_venus_mean_longitude=(_venus_mean_longitude-py.int(_venus_mean_longitude));
return _venus_mean_longitude;
}
// Same Astral lunar series, specialized to direct numeric operations.
export function moon_position(jd2000){
const a=[moon_mean_longitude(jd2000),moon_mean_anomoly(jd2000),
moon_argument_of_latitude(jd2000),moon_mean_elongation_from_sun(jd2000),
longitude_lunar_ascending_node(jd2000),null,sun_mean_longitude(jd2000),
sun_mean_anomoly(jd2000),null,null,null,venus_mean_longitude(jd2000)];
const T=jd2000/36525+1; let v=0,u=0,w=0;
v+=0.39558*1*sin(((0+a[2]*(1))+a[4]*(1))*2*pi);
v+=0.082*1*sin((0+a[2]*(1))*2*pi);
v+=0.03257*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[4]*(-1))*2*pi);
v+=0.01092*1*sin((((0+a[1]*(1))+a[2]*(1))+a[4]*(1))*2*pi);
v+=0.00666*1*sin(((0+a[1]*(1))+a[2]*(-1))*2*pi);
v+=-0.00644*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[3]*(-2))+a[4]*(1))*2*pi);
v+=-0.00331*1*sin((((0+a[2]*(1))+a[3]*(-2))+a[4]*(1))*2*pi);
v+=-0.00304*1*sin(((0+a[2]*(1))+a[3]*(-2))*2*pi);
v+=-0.0024*1*sin(((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-2))+a[4]*(-1))*2*pi);
v+=0.00226*1*sin(((0+a[1]*(1))+a[2]*(1))*2*pi);
v+=-0.00108*1*sin((((0+a[1]*(1))+a[2]*(1))+a[3]*(-2))*2*pi);
v+=-0.00079*1*sin(((0+a[2]*(1))+a[4]*(-1))*2*pi);
v+=0.00078*1*sin((((0+a[2]*(1))+a[3]*(2))+a[4]*(1))*2*pi);
v+=0.00066*1*sin((((0+a[2]*(1))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=-0.00062*1*sin((((0+a[2]*(1))+a[4]*(1))+a[7]*(1))*2*pi);
v+=-0.0005*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-2))*2*pi);
v+=0.00045*1*sin((((0+a[1]*(2))+a[2]*(1))+a[4]*(1))*2*pi);
v+=-0.00031*1*sin(((((0+a[1]*(2))+a[2]*(1))+a[3]*(-2))+a[4]*(1))*2*pi);
v+=-0.00027*1*sin((((((0+a[1]*(1))+a[2]*(1))+a[3]*(-2))+a[4]*(1))+a[7]*(1))*2*pi);
v+=-0.00024*1*sin(((((0+a[2]*(1))+a[3]*(-2))+a[4]*(1))+a[7]*(1))*2*pi);
v+=-0.00021*T*sin(((0+a[2]*(1))+a[4]*(1))*2*pi);
v+=0.00018*1*sin((((0+a[2]*(1))+a[3]*(-1))+a[4]*(1))*2*pi);
v+=0.00016*1*sin(((0+a[2]*(1))+a[3]*(2))*2*pi);
v+=0.00016*1*sin(((((0+a[1]*(1))+a[2]*(-1))+a[4]*(-1))+a[7]*(-1))*2*pi);
v+=-0.00016*1*sin((((0+a[1]*(2))+a[2]*(-1))+a[4]*(-1))*2*pi);
v+=-0.00015*1*sin((((0+a[2]*(1))+a[3]*(-2))+a[7]*(1))*2*pi);
v+=-0.00012*1*sin((((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-2))+a[4]*(-1))+a[7]*(1))*2*pi);
v+=-0.00011*1*sin(((((0+a[1]*(1))+a[2]*(-1))+a[4]*(-1))+a[7]*(1))*2*pi);
v+=9e-05*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=9e-05*1*sin(((0+a[1]*(2))+a[2]*(1))*2*pi);
v+=8e-05*1*sin(((0+a[1]*(2))+a[2]*(-1))*2*pi);
v+=8e-05*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[3]*(2))+a[4]*(1))*2*pi);
v+=-8e-05*1*sin((((0+a[2]*(3))+a[3]*(-2))+a[4]*(1))*2*pi);
v+=7e-05*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[3]*(2))*2*pi);
v+=-7e-05*1*sin(((((0+a[1]*(2))+a[2]*(-1))+a[3]*(-2))+a[4]*(-1))*2*pi);
v+=-7e-05*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[4]*(1))+a[7]*(1))*2*pi);
v+=-6e-05*1*sin((((0+a[2]*(1))+a[3]*(1))+a[4]*(1))*2*pi);
v+=6e-05*1*sin((((0+a[2]*(1))+a[3]*(-2))+a[7]*(-1))*2*pi);
v+=6e-05*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[4]*(1))*2*pi);
v+=6e-05*1*sin(((((0+a[2]*(1))+a[3]*(2))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=-5e-05*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[3]*(-2))+a[7]*(1))*2*pi);
v+=-4e-05*1*sin((((0+a[1]*(2))+a[2]*(1))+a[3]*(-2))*2*pi);
v+=4e-05*1*sin((((0+a[1]*(1))+a[2]*(-3))+a[4]*(-1))*2*pi);
v+=4e-05*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[7]*(-1))*2*pi);
v+=-3e-05*1*sin((((0+a[1]*(1))+a[2]*(-1))+a[7]*(1))*2*pi);
v+=3e-05*1*sin(((0+a[2]*(1))+a[3]*(-1))*2*pi);
v+=3e-05*1*sin(((((0+a[2]*(1))+a[3]*(-2))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=-3e-05*1*sin((((0+a[2]*(1))+a[3]*(-2))+a[4]*(-1))*2*pi);
v+=3e-05*1*sin((((((0+a[1]*(1))+a[2]*(1))+a[3]*(-2))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=3e-05*1*sin(((0+a[2]*(1))+a[7]*(-1))*2*pi);
v+=-3e-05*1*sin(((((0+a[2]*(1))+a[3]*(-1))+a[4]*(1))+a[7]*(-1))*2*pi);
v+=-2e-05*1*sin(((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-2))+a[7]*(1))*2*pi);
v+=-2e-05*1*sin(((0+a[2]*(1))+a[7]*(1))*2*pi);
v+=2e-05*1*sin(((((0+a[1]*(1))+a[2]*(1))+a[3]*(-1))+a[4]*(1))*2*pi);
v+=-2e-05*1*sin((((0+a[1]*(1))+a[2]*(1))+a[4]*(-1))*2*pi);
v+=2e-05*1*sin((((0+a[1]*(3))+a[2]*(1))+a[4]*(1))*2*pi);
v+=-2e-05*1*sin(((((0+a[1]*(2))+a[2]*(-1))+a[3]*(-4))+a[4]*(-1))*2*pi);
v+=2e-05*1*sin((((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-2))+a[4]*(-1))+a[7]*(-1))*2*pi);
v+=-2e-05*T*sin((((0+a[1]*(1))+a[2]*(-1))+a[4]*(-1))*2*pi);
v+=-2e-05*1*sin(((((0+a[1]*(1))+a[2]*(-1))+a[3]*(-4))+a[4]*(-1))*2*pi);
v+=-2e-05*1*sin((((0+a[1]*(1))+a[2]*(1))+a[3]*(-4))*2*pi);
v+=-2e-05*1*sin((((0+a[1]*(2))+a[2]*(-1))+a[3]*(-2))*2*pi);
v+=2e-05*1*sin((((0+a[1]*(1))+a[2]*(1))+a[3]*(2))*2*pi);
v+=2e-05*1*sin((((0+a[1]*(1))+a[2]*(1))+a[7]*(-1))*2*pi);
u+=1*1*cos(0*2*pi);
u+=-0.10828*1*cos((0+a[1]*(1))*2*pi);
u+=-0.0188*1*cos(((0+a[1]*(1))+a[3]*(-2))*2*pi);
u+=-0.01479*1*cos((0+a[3]*(2))*2*pi);
u+=0.00181*1*cos(((0+a[1]*(2))+a[3]*(-2))*2*pi);
u+=-0.00147*1*cos((0+a[1]*(2))*2*pi);
u+=-0.00105*1*cos(((0+a[3]*(2))+a[7]*(-1))*2*pi);
u+=-0.00075*1*cos((((0+a[1]*(1))+a[3]*(-2))+a[7]*(1))*2*pi);
u+=-0.00067*1*cos(((0+a[1]*(1))+a[7]*(-1))*2*pi);
u+=0.00057*1*cos((0+a[3]*(1))*2*pi);
u+=0.00055*1*cos(((0+a[1]*(1))+a[7]*(1))*2*pi);
u+=-0.00046*1*cos(((0+a[1]*(1))+a[3]*(2))*2*pi);
u+=0.00041*1*cos(((0+a[1]*(1))+a[2]*(-2))*2*pi);
u+=0.00024*1*cos((0+a[7]*(1))*2*pi);
u+=0.00017*1*cos(((0+a[3]*(2))+a[7]*(1))*2*pi);
u+=0.00013*1*cos((((0+a[1]*(1))+a[3]*(-2))+a[7]*(-1))*2*pi);
u+=-0.0001*1*cos(((0+a[1]*(1))+a[3]*(-4))*2*pi);
u+=-9e-05*1*cos(((0+a[3]*(1))+a[7]*(1))*2*pi);
u+=7e-05*1*cos((((0+a[1]*(2))+a[3]*(-2))+a[7]*(1))*2*pi);
u+=6e-05*1*cos(((0+a[1]*(3))+a[3]*(-2))*2*pi);
u+=6e-05*1*cos(((0+a[2]*(2))+a[3]*(-2))*2*pi);
u+=-5e-05*1*cos(((0+a[3]*(2))+a[7]*(-2))*2*pi);
u+=-5e-05*1*cos(((0+a[1]*(2))+a[3]*(-4))*2*pi);
u+=5e-05*1*cos((((0+a[1]*(1))+a[2]*(2))+a[3]*(-2))*2*pi);
u+=-5e-05*1*cos(((0+a[1]*(1))+a[3]*(-1))*2*pi);
u+=-4e-05*1*cos((((0+a[1]*(1))+a[3]*(2))+a[7]*(-1))*2*pi);
u+=-4e-05*1*cos((0+a[1]*(3))*2*pi);
u+=-3e-05*1*cos((((0+a[1]*(1))+a[3]*(-4))+a[7]*(1))*2*pi);
u+=-3e-05*1*cos(((0+a[1]*(2))+a[2]*(-2))*2*pi);
u+=-3e-05*1*cos((0+a[2]*(2))*2*pi);
w+=0.10478*1*sin((0+a[1]*(1))*2*pi);
w+=-0.04105*1*sin(((0+a[2]*(2))+a[4]*(2))*2*pi);
w+=-0.0213*1*sin(((0+a[1]*(1))+a[3]*(-2))*2*pi);
w+=-0.01779*1*sin(((0+a[2]*(2))+a[4]*(1))*2*pi);
w+=0.01774*1*sin((0+a[4]*(1))*2*pi);
w+=0.00987*1*sin((0+a[3]*(2))*2*pi);
w+=-0.00338*1*sin((((0+a[1]*(1))+a[2]*(-2))+a[4]*(-2))*2*pi);
w+=-0.00309*1*sin((0+a[7]*(1))*2*pi);
w+=-0.0019*1*sin((0+a[2]*(2))*2*pi);
w+=-0.00144*1*sin(((0+a[1]*(1))+a[4]*(1))*2*pi);
w+=-0.00144*1*sin((((0+a[1]*(1))+a[2]*(-2))+a[4]*(-1))*2*pi);
w+=-0.00113*1*sin((((0+a[1]*(1))+a[2]*(2))+a[4]*(2))*2*pi);
w+=-0.00094*1*sin((((0+a[1]*(1))+a[3]*(-2))+a[7]*(1))*2*pi);
w+=-0.00092*1*sin(((0+a[1]*(2))+a[3]*(-2))*2*pi);
w+=0.00071*1*sin(((0+a[3]*(2))+a[7]*(-1))*2*pi);
w+=0.0007*1*sin((0+a[1]*(2))*2*pi);
w+=0.00067*1*sin(((((0+a[1]*(1))+a[2]*(2))+a[3]*(-2))+a[4]*(2))*2*pi);
w+=0.00066*1*sin((((0+a[2]*(2))+a[3]*(-2))+a[4]*(1))*2*pi);
w+=-0.00066*1*sin(((0+a[3]*(2))+a[4]*(1))*2*pi);
w+=0.00061*1*sin(((0+a[1]*(1))+a[7]*(-1))*2*pi);
w+=-0.00058*1*sin((0+a[3]*(1))*2*pi);
w+=-0.00049*1*sin((((0+a[1]*(1))+a[2]*(2))+a[4]*(1))*2*pi);
w+=-0.00049*1*sin(((0+a[1]*(1))+a[4]*(-1))*2*pi);
w+=-0.00042*1*sin(((0+a[1]*(1))+a[7]*(1))*2*pi);
w+=0.00034*1*sin((((0+a[2]*(2))+a[3]*(-2))+a[4]*(2))*2*pi);
w+=-0.00026*1*sin(((0+a[2]*(2))+a[3]*(-2))*2*pi);
w+=0.00025*1*sin(((((0+a[1]*(1))+a[2]*(-2))+a[3]*(-2))+a[4]*(-2))*2*pi);
w+=0.00024*1*sin(((0+a[1]*(1))+a[2]*(-2))*2*pi);
w+=0.00023*1*sin(((((0+a[1]*(1))+a[2]*(2))+a[3]*(-2))+a[4]*(1))*2*pi);
w+=0.00023*1*sin((((0+a[1]*(1))+a[3]*(-2))+a[4]*(-1))*2*pi);
w+=0.00019*1*sin(((0+a[1]*(1))+a[3]*(2))*2*pi);
w+=0.00012*1*sin((((0+a[1]*(1))+a[3]*(-2))+a[7]*(-1))*2*pi);
w+=0.00011*1*sin((((0+a[1]*(1))+a[3]*(-2))+a[4]*(1))*2*pi);
w+=0.00011*1*sin(((((0+a[1]*(1))+a[2]*(-2))+a[3]*(-2))+a[4]*(-1))*2*pi);
w+=-0.0001*1*sin(((0+a[3]*(2))+a[7]*(1))*2*pi);
w+=9e-05*1*sin(((0+a[1]*(1))+a[3]*(-1))*2*pi);
w+=8e-05*1*sin(((0+a[3]*(1))+a[7]*(1))*2*pi);
w+=-8e-05*1*sin((((0+a[2]*(2))+a[3]*(2))+a[4]*(2))*2*pi);
w+=-8e-05*1*sin((0+a[4]*(2))*2*pi);
w+=-7e-05*1*sin((((0+a[2]*(2))+a[4]*(2))+a[7]*(-1))*2*pi);
w+=6e-05*1*sin((((0+a[2]*(2))+a[4]*(2))+a[7]*(1))*2*pi);
w+=-5e-05*1*sin(((0+a[1]*(1))+a[2]*(2))*2*pi);
w+=5e-05*1*sin((0+a[1]*(3))*2*pi);
w+=-5e-05*1*sin((((0+a[1]*(1))+a[6]*(16))+a[11]*(-18))*2*pi);
w+=-5e-05*1*sin((((0+a[1]*(2))+a[2]*(2))+a[4]*(2))*2*pi);
w+=4e-05*T*sin(((0+a[2]*(2))+a[4]*(2))*2*pi);
w+=4e-05*1*cos((((0+a[1]*(1))+a[6]*(16))+a[11]*(-18))*2*pi);
w+=-4e-05*1*sin((((0+a[1]*(1))+a[2]*(-2))+a[3]*(2))*2*pi);
w+=-4e-05*1*sin(((0+a[1]*(1))+a[3]*(-4))*2*pi);
w+=-4e-05*1*sin(((0+a[1]*(3))+a[3]*(-2))*2*pi);
w+=-4e-05*1*sin((((0+a[2]*(2))+a[3]*(2))+a[4]*(1))*2*pi);
w+=-4e-05*1*sin(((0+a[3]*(2))+a[4]*(-1))*2*pi);
w+=-3e-05*1*sin((0+a[7]*(2))*2*pi);
w+=-3e-05*1*sin((((0+a[1]*(1))+a[3]*(-2))+a[7]*(2))*2*pi);
w+=3e-05*1*sin(((((0+a[2]*(2))+a[3]*(-2))+a[4]*(1))+a[7]*(1))*2*pi);
w+=-3e-05*1*sin((((0+a[3]*(2))+a[4]*(1))+a[7]*(-1))*2*pi);
w+=3e-05*1*sin(((((0+a[1]*(2))+a[2]*(2))+a[3]*(-2))+a[4]*(2))*2*pi);
w+=3e-05*1*sin(((0+a[3]*(2))+a[7]*(-2))*2*pi);
w+=-3e-05*1*sin((((0+a[1]*(2))+a[3]*(-2))+a[7]*(1))*2*pi);
w+=3e-05*1*sin((((((0+a[1]*(1))+a[2]*(2))+a[3]*(-2))+a[4]*(2))+a[7]*(1))*2*pi);
w+=-3e-05*1*sin(((0+a[1]*(2))+a[3]*(-4))*2*pi);
w+=2e-05*1*sin(((((0+a[2]*(2))+a[3]*(-2))+a[4]*(2))+a[7]*(1))*2*pi);
w+=-2e-05*1*sin((((0+a[1]*(2))+a[2]*(2))+a[4]*(1))*2*pi);
w+=-2e-05*1*sin(((0+a[1]*(2))+a[4]*(-1))*2*pi);
w+=2e-05*T*cos((((0+a[1]*(1))+a[6]*(16))+a[11]*(-18))*2*pi);
w+=2e-05*1*sin((0+a[3]*(4))*2*pi);
w+=-2e-05*1*sin((((0+a[2]*(2))+a[3]*(-1))+a[4]*(2))*2*pi);
w+=-2e-05*1*sin((((0+a[1]*(1))+a[2]*(2))+a[3]*(-2))*2*pi);
w+=-2e-05*1*sin(((0+a[1]*(2))+a[4]*(1))*2*pi);
w+=-2e-05*1*sin((((0+a[1]*(2))+a[2]*(-2))+a[4]*(-1))*2*pi);
w+=2e-05*1*sin((((0+a[1]*(1))+a[3]*(2))+a[7]*(-1))*2*pi);
w+=2e-05*1*sin(((0+a[1]*(2))+a[7]*(-1))*2*pi);
w+=-2e-05*1*sin((((0+a[1]*(1))+a[3]*(-4))+a[7]*(1))*2*pi);
w+=2e-05*T*sin((((0+a[1]*(1))+a[6]*(16))+a[11]*(-18))*2*pi);
w+=-2e-05*1*sin(((((0+a[1]*(1))+a[2]*(-2))+a[4]*(-2))+a[7]*(-1))*2*pi);
w+=2e-05*1*sin((((0+a[1]*(2))+a[2]*(-2))+a[4]*(-2))*2*pi);
w+=-2e-05*1*sin((((0+a[1]*(1))+a[3]*(2))+a[4]*(1))*2*pi);
w+=-2e-05*1*sin(((((0+a[1]*(1))+a[2]*(-2))+a[3]*(2))+a[4]*(-1))*2*pi);
const right_ascension=asin(w/sqrt(u-v*v))+a[0]*2*pi;
return AstralBodyPosition(right_ascension,asin(v/sqrt(u)),60.40974*sqrt(u));
}
export function refraction_at_zenith(zenith){
let elevation,refraction_correction,step1,step2,step3,te;

elevation=(90-zenith);
if(((elevation>=85.0))){return 0;}
refraction_correction=0.0;
te=tan(radians(elevation));
if(((elevation>5.0))){refraction_correction=(((58.1/te)-(0.07/py.mul(py.mul(te,te),te)))+(8.6e-05/py.mul(py.mul(py.mul(py.mul(te,te),te),te),te)));}else{if(((elevation>(-0.575)))){step1=((-12.79)+(elevation*0.711));
step2=(103.4+(elevation*step1));
step3=((-518.2)+(elevation*step2));
refraction_correction=(1735.0+(elevation*step3));}else{refraction_correction=((-20.774)/te);}}
refraction_correction=(refraction_correction/3600.0);
return refraction_correction;
}
export function _sin(deg){

return math.sin(math.radians(deg));
}
export function _cos(deg){

return math.cos(math.radians(deg));
}
export function _eclipse_at_lunation(k){
let a1,e,eclipse,f,f1,gamma,jde,mm,ms,om,p,q,t,u,w;

t=(k/1236.85);
jde=((((2451550.09766+(29.530588861*k))+(0.00015437*Math.pow(t,2)))-(1.5e-07*Math.pow(t,3)))+(7.3e-10*Math.pow(t,4)));
e=((1-(0.002516*t))-(7.4e-06*Math.pow(t,2)));
ms=(((2.5534+(29.1053567*k))-(1.4e-06*Math.pow(t,2)))-(1.1e-07*Math.pow(t,3)));
mm=((((201.5643+(385.81693528*k))+(0.0107582*Math.pow(t,2)))+(1.238e-05*Math.pow(t,3)))-(5.8e-08*Math.pow(t,4)));
f=((((160.7108+(390.67050284*k))-(0.0016118*Math.pow(t,2)))-(2.27e-06*Math.pow(t,3)))+(1.1e-08*Math.pow(t,4)));
om=(((124.7746-(1.56375588*k))+(0.0020672*Math.pow(t,2)))+(2.15e-06*Math.pow(t,3)));
if(((py.abs(_sin(f))>_NODE_REJECT))){return null;}
f1=(f-py.mul(0.02665,_sin(om)));
a1=((299.77+(0.107408*k))-(0.009173*Math.pow(t,2)));
jde=(jde+((((((py.add(py.add((((((py.add(py.add(py.mul((-0.4065),_sin(mm)),py.mul((0.1727*e),_sin(ms))),py.mul(0.0161,_sin((2*mm))))-py.mul(0.0097,_sin((2*f1))))+py.mul((0.0073*e),_sin((mm-ms))))-py.mul((0.005*e),_sin((mm+ms))))-py.mul(0.0023,_sin((mm-(2*f1)))))+py.mul((0.0021*e),_sin((2*ms)))),py.mul(0.0012,_sin((mm+(2*f1))))),py.mul((0.0006*e),_sin(((2*mm)+ms))))-py.mul(0.0004,_sin((3*mm))))-py.mul((0.0003*e),_sin((ms+(2*f1)))))+py.mul(0.0003,_sin(a1)))-py.mul((0.0002*e),_sin((ms-(2*f1)))))-py.mul((0.0002*e),_sin(((2*mm)-ms))))-py.mul(0.0002,_sin(om))));
p=py.add(((((py.add(py.mul((0.207*e),_sin(ms)),py.mul((0.0024*e),_sin((2*ms))))-py.mul(0.0392,_sin(mm)))+py.mul(0.0116,_sin((2*mm))))-py.mul((0.0073*e),_sin((mm+ms))))+py.mul((0.0067*e),_sin((mm-ms)))),py.mul(0.0118,_sin((2*f1))));
q=(((((5.2207-py.mul((0.0048*e),_cos(ms)))+py.mul((0.002*e),_cos((2*ms))))-py.mul(0.3299,_cos(mm)))-py.mul((0.006*e),_cos((mm+ms))))+py.mul((0.0041*e),_cos((mm-ms))));
w=py.abs(_cos(f1));
gamma=py.mul(py.add(py.mul(p,_cos(f1)),py.mul(q,_sin(f1))),(1-(0.0048*w)));
u=((((0.0059+py.mul((0.0046*e),_cos(ms)))-py.mul(0.0182,_cos(mm)))+py.mul(0.0004,_cos((2*mm))))-py.mul((0.0005*e),_cos((ms+mm))));
eclipse=LunarEclipse(_jde_to_utc(jde),gamma,u,(0.5458+py.mul(0.04,_cos(mm))));
if(((eclipse.penumbral_magnitude<=0))){return null;}
return eclipse;
}
export function _overlap_area(r1,r2,d){
let a1,a2,triangle;

if(((d>=(r1+r2)))){return 0.0;}
if(((d<=py.abs((r1-r2))))){return (math.pi*Math.pow(Math.min(r1,r2),2));}
a1=math.acos(((((d*d)+(r1*r1))-(r2*r2))/((2*d)*r1)));
a2=math.acos(((((d*d)+(r2*r2))-(r1*r1))/((2*d)*r2)));
triangle=(0.5*math.sqrt(Math.max(0.0,((((((-d)+r1)+r2)*((d+r1)-r2))*((d-r1)+r2))*((d+r1)+r2)))));
return ((((r1*r1)*a1)+((r2*r2)*a2))-triangle);
}
