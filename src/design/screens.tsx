import type {ReactNode} from 'react';
import {Button,Card} from './components';
import {Icon,type IconName} from './icons';

export function ScreenHeading({title, detail, children}: {title: string; detail?: string; children?: ReactNode}) {
  return <header className="gym-page-heading"><div>{detail && <p>{detail}</p>}<h1>{title}</h1></div>{children}</header>;
}

export function Destination({icon,title,detail,onClick}: {icon: IconName; title: string; detail?: string; onClick: () => void}) {
  return <Button className="gym-destination" onClick={onClick}>
    <span className="gym-destination-icon"><Icon name={icon}/></span>
    <span className="gym-destination-text"><b>{title}</b>{detail && <small>{detail}</small>}</span><Icon name="next"/>
  </Button>;
}

export function EmptyState({title,children}: {title: string; children?: ReactNode}) {
  return <Card className="gym-empty"><strong>{title}</strong>{children}</Card>;
}

export function PageAction({children}: {children:ReactNode}) {
  return <div className="gym-page-action">{children}</div>;
}

export const formatNumber = (value: number) => value.toLocaleString('ru-RU',{maximumFractionDigits:1});
export const shortDate = (value: string) => new Date(value+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
