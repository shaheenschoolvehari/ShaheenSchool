'use client';

import { resolveTheme, themeToCssVars } from './engine';
import {
    formatValidUntil,
    type IdCardDesignKey,
    type IdCardEngine,
    type IdCardKind,
    type IdCardPerson,
    type SchoolCardInfo,
} from './types';
import './id-cards.css';

function initials(name: string) {
    return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'ID';
}

function Photo({
    person, show, className,
}: { person: IdCardPerson; show: boolean; className?: string }) {
    if (!show) return null;
    if (person.photoUrl) {
        return <img src={person.photoUrl} alt="" className={`idc-photo ${className || ''}`} />;
    }
    return (
        <div className={`idc-photo-fallback ${className || ''}`}>{initials(person.name)}</div>
    );
}

export function SchoolIdCard({
    kind,
    design,
    person,
    school,
    validUntil,
    layout,
}: {
    kind: IdCardKind;
    design: IdCardDesignKey;
    person: IdCardPerson;
    school: SchoolCardInfo;
    validUntil?: string | null;
    layout: IdCardEngine;
}) {
    const kindLabel = kind === 'employee' ? 'Staff ID' : 'Student ID';
    const validText = `Valid till ${formatValidUntil(validUntil)}`;
    const nameCls = layout.nameSize === 'compact' ? 'idc-name compact' : 'idc-name';
    const showPhoto = layout.showPhoto !== false;
    const theme = resolveTheme(design, layout.themes?.[design]);
    const cls = [
        'idc-card',
        `idc-d-${design}`,
        `idc-orient-${layout.orientation || 'landscape'}`,
        `idc-shape-${layout.photoShape || 'rounded'}`,
        `idc-pos-${layout.photoPosition || 'left'}`,
        layout.showKindChip === false ? 'idc-hide-chip' : '',
    ].filter(Boolean).join(' ');

    const logo = school.logoUrl ? (
        <img src={school.logoUrl} alt="" className="idc-logo" />
    ) : (
        <div className="idc-logo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 800, color: theme.primary }}>
            {initials(school.schoolName || 'S')}
        </div>
    );

    const header = (
        <div className="idc-header">
            {logo}
            <div className="idc-school">{school.schoolName || 'School'}</div>
        </div>
    );

    const meta = (
        <div className="idc-meta">
            <span className="idc-kind-chip">{kindLabel}</span>
            <div className={nameCls}>{person.name}</div>
            <div className="idc-role">{person.subtitle || '—'}</div>
        </div>
    );

    const footer = <div className="idc-footer"><span className="idc-valid">{validText}</span></div>;

    const style = themeToCssVars(theme, layout);

    if (design === 'staffsplit') {
        return (
            <article className={cls} style={style}>
                <div className="idc-side">
                    {logo}
                    <Photo person={person} show={showPhoto} />
                </div>
                <div className="idc-main">
                    <div className="idc-school">{school.schoolName || 'School'}</div>
                    {meta}
                    {footer}
                </div>
            </article>
        );
    }

    if (design === 'lanyard') {
        return (
            <article className={cls} style={style}>
                <div className="idc-hole" />
                {logo}
                <div className="idc-school">{school.schoolName || 'School'}</div>
                <Photo person={person} show={showPhoto} />
                {meta}
                {footer}
            </article>
        );
    }

    if (design === 'crest') {
        return (
            <article className={cls} style={style}>
                {logo}
                <div className="idc-school">{school.schoolName || 'School'}</div>
                <Photo person={person} show={showPhoto} />
                {meta}
                {footer}
            </article>
        );
    }

    return (
        <article className={cls} style={style}>
            {header}
            <div className="idc-body">
                <Photo person={person} show={showPhoto} />
                {meta}
            </div>
            {footer}
        </article>
    );
}

export function SamplePerson(kind: IdCardKind): IdCardPerson {
    return kind === 'employee'
        ? { id: 'sample-emp', name: 'Sara Ahmed', subtitle: 'Senior Teacher' }
        : { id: 'sample-stu', name: 'Ali Hassan', subtitle: 'Class 5 — A' };
}
